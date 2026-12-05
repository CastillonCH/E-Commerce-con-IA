# Seguridad y cumplimiento normativo

Revisión hecha el 5 de diciembre de 2026 (rama `mejoras/seguridad`). Resume qué
protege la plataforma, qué se corrigió y qué falta configurar antes de operar.

## Controles existentes

| Área | Control |
|---|---|
| Inyección SQL | Todas las consultas usan parámetros (`$1, $2…`); los fragmentos dinámicos son constantes del código. |
| Sesiones | JWT HS256 firmado con `AUTH_SECRET` (mínimo 32 caracteres), cookie `httpOnly` + `SameSite=Lax` (+ `Secure` en producción). Personal: 2 h; clientes: 8 h. En cada petición se confirma contra la base que la cuenta existe, está activa y no cambió de rol. |
| Autorización | `proxy.ts` hace una comprobación optimista; cada página, Server Action y ruta vuelve a verificar el rol. Las acciones del panel usan `getStaffSession()`, que además exige haber cambiado la contraseña temporal. |
| Contraseñas | bcrypt (costo 10). Personal: contraseña temporal aleatoria que se cambia al primer ingreso. |
| Precios | El precio y el stock del pedido los toma la base (`fn_crear_pedido`), nunca el navegador. |
| Cabeceras | CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`; en producción, HSTS y `upgrade-insecure-requests`. |

## Corregido en esta revisión

| # | Riesgo | Corrección |
|---|---|---|
| 1 | Next.js 16.3.3 con vulnerabilidades críticas (RCE, SSRF, envenenamiento de caché) y dependencias vulnerables (zod, sharp, follow-redirects) | Next 16.5.0 y `npm audit fix`: **0 vulnerabilidades** en dependencias de producción. |
| 2 | Sin límite de intentos (fuerza bruta, saturar la IA) | `lib/rate-limit.ts`: login 5 fallos/15 min por correo y 20 por IP; registro 10/h por IP; asistente 30 mensajes y 10 fotos/min por IP; Libro de Reclamaciones 5/h por IP. |
| 3 | Contraseña de las cuentas demo publicada en el repositorio | En producción, entrar al panel con esa contraseña obliga a cambiarla (las pruebas E2E lo desactivan con `PERMITIR_PASSWORD_DEMO=1`). |
| 4 | Toma de cuenta con Google (registro sin verificar correo + vinculación por correo) | Google (correo verificado) desactiva la contraseña previa y cierra todas las sesiones de esa cuenta; si el correo ya está ligado a otra cuenta de Google, se rechaza. Se agregó PKCE al flujo OAuth. |
| 5 | XSS almacenado en el JSON-LD de la ficha de producto | Se escapa `<` como `<`. |
| 6 | Redirección abierta (`?from=/%09/otro.com`) | `safeRedirect` rechaza caracteres de control y barras invertidas y valida el origen con `new URL()`. |
| 7 | Servicio de IA sin clave y con CORS `*` | `AI_API_KEY` configurada, sin CORS (solo lo llama el servidor), comparación en tiempo constante. |
| 8 | Fotos validadas solo por el tipo declarado | `lib/imagen-segura.ts` verifica la firma real (PNG, JPEG, WEBP). |
| 9 | Inyección de fórmulas en el CSV del dataset | Se antepone `'` a valores que empiezan con `= + - @`. |
| 10 | Sesiones que seguían válidas tras cambiar la contraseña | `usuarios.sesiones_invalidadas_en`: las sesiones anteriores al cambio dejan de valer. |
| 11 | Login/logout CSRF | `lib/origen.ts` rechaza POST de otro origen. |
| 12 | Contraseña de cliente de 6 caracteres | Mínimo 8, máximo 72 (límite de bcrypt). |
| 13 | Errores internos de la base mostrados al cliente | El checkout solo muestra los mensajes de negocio (stock, disponibilidad). |
| — | Calidad: el asistente promediaba SigLIP 2 con ResNet/EfficientNet en la búsqueda por foto | Usa solo SigLIP 2, el modelo de imagen en producción. |

Pruebas nuevas: `lib/seguridad.test.ts`.

## Cumplimiento normativo (Perú)

- **Libro de Reclamaciones virtual** (Código de Protección y Defensa del Consumidor, arts. 150-151, modificados por la Ley 32495; DS 011-2011-PCM y modificatorias): `/libro-de-reclamaciones` con la hoja oficial (número correlativo `LR-AAAA-NNNNNN`), enlace permanente en el pie de página y bandeja `/admin/reclamaciones` con el plazo de 15 días hábiles (`lib/dias-habiles.ts`, feriados nacionales incluidos).
- **Protección de datos personales** (Ley 29733 y DS 016-2024-JUS): `/privacidad`, aceptación de Términos y Privacidad al registrarse y consentimiento **expreso y opcional** para publicidad (`usuarios.acepto_terminos_en`, `usuarios.consentimiento_publicidad`).
- **Términos y condiciones**: `/terminos`.
- Migración: `db/migraciones/008_seguridad_y_libro_de_reclamaciones.sql`.

## Login con Google

Proyecto de Google Cloud **NovaStore** (`novastore-516815`), cliente OAuth
«NovaStore web (local)» con origen `http://localhost:3000` y redirección
`http://localhost:3000/api/auth/google/callback`. La app está en **modo de
prueba**: solo entran los correos agregados en Google Auth Platform → Público →
Usuarios de prueba. Las credenciales van en `.env.local`
(`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), nunca en el repositorio.

## Pendiente antes de operar en producción

1. Completar en `.env.local` los datos reales de la empresa (`EMPRESA_RUC`, `EMPRESA_DOMICILIO`, `EMPRESA_CORREO_ATENCION`, `EMPRESA_CORREO_PRIVACIDAD`).
2. Configurar un servidor de correo para enviar la constancia y la respuesta del Libro de Reclamaciones automáticamente (hoy el panel arma el correo para enviarlo a mano).
3. No sembrar cuentas de personal en producción y usar `AUTH_SECRET` y `AI_API_KEY` propios.
4. Si hay varias réplicas del servidor, mover el límite de intentos a Redis o a la base.
5. Inscribir el banco de datos de clientes ante la ANPD y revisar si corresponde designar un Oficial de Datos Personales.
6. Publicar la app de Google y registrar el dominio real como origen y redirección.
7. Las herramientas de pruebas (Vitest 3) tienen avisos de `npm audit` que no afectan a la tienda; se resuelven al migrar a Vitest 5 y Vite 8.

## Acceso del personal: 2FA, auditoría, red y CAPTCHA

- **Doble factor (TOTP, RFC 6238)** para todo el personal, compatible con Google Authenticator, Microsoft Authenticator o Authy. Al primer ingreso se obliga a configurarlo en `/admin/doble-factor` (QR + 8 códigos de respaldo de un solo uso). El secreto se guarda cifrado (AES-256-GCM, clave derivada de `AUTH_SECRET`), los códigos de respaldo como hash SHA-256 y un mismo código no puede reutilizarse. Un ADMIN puede restablecer el 2FA de un miembro desde *Personal*.
- **Registro de auditoría** (`novastore.eventos_seguridad`, migración 009): cada intento de login (tienda y panel), 2FA, registro, Google, cambio de clave y bloqueo guarda fecha, email, IP, navegador y resultado. La tabla es inmutable (un trigger impide UPDATE/DELETE). Vista para ADMIN en `/admin/auditoria`, con resumen de 24 h y filtros.
- **Alertas**: 10 o más fallos en 15 minutos desde una misma IP o contra un mismo email generan una alerta en el panel, en el log del servidor y, si se configura, en `ALERTA_SEGURIDAD_WEBHOOK`.
- **Restricción de red**: en producción, `ADMIN_IPS_PERMITIDAS` (red de la empresa o VPN) y/o `ADMIN_HOST` (p. ej. `panel.novastore.pe`). Fuera de eso el panel responde 404, como si no existiera. La IP real se lee de `X-Forwarded-For` según `PROXIES_CONFIABLES`, para que no pueda falsificarse.
- **CAPTCHA** tras 3 intentos fallidos (por IP o por email), en el login de clientes y del personal. Es una prueba de trabajo propia (sin Google ni servicios externos, sin cookies de rastreo): el navegador resuelve un desafío firmado con HMAC, válido 5 minutos y de un solo uso.

Antes de producción: aplicar `db/migraciones/009_doble_factor_y_auditoria.sql`, definir `ADMIN_HOST`/`ADMIN_IPS_PERMITIDAS` y `PROXIES_CONFIABLES`, y no cambiar `AUTH_SECRET` sin avisar al personal.

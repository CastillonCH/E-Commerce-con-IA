import type { Metadata } from "next";
import Link from "next/link";
import { EMPRESA, VERSION_DOCUMENTOS_LEGALES, datoEmpresa } from "@/lib/empresa";
import { DocumentoLegal } from "@/components/shop/DocumentoLegal";

export const metadata: Metadata = { title: "Política de privacidad" };

export default function PrivacidadPage() {
  return (
    <DocumentoLegal titulo="Política de privacidad" version={VERSION_DOCUMENTOS_LEGALES}>
      <section>
        <p>
          En {EMPRESA.nombreComercial} protegemos tus datos personales conforme a la Ley N.º 29733, Ley de Protección
          de Datos Personales, y su reglamento (Decreto Supremo N.º 016-2024-JUS). Aquí te explicamos qué datos
          tratamos, para qué y cómo ejercer tus derechos.
        </p>
      </section>
      <section>
        <h2>1. Responsable del tratamiento</h2>
        <p>
          {EMPRESA.razonSocial}, RUC {datoEmpresa(EMPRESA.ruc)}, con domicilio en {datoEmpresa(EMPRESA.domicilio)}.
          Correo para temas de privacidad: {datoEmpresa(EMPRESA.correoPrivacidad)}.
        </p>
      </section>
      <section>
        <h2>2. Qué datos tratamos</h2>
        <ul>
          <li><strong>Cuenta:</strong> nombre y correo. Si te registras con contraseña, guardamos solo un resumen cifrado (hash bcrypt), nunca la contraseña. Si entras con Google, recibimos tu nombre, correo y un identificador de tu cuenta de Google.</li>
          <li><strong>Pedidos:</strong> productos comprados, nombre, dirección, ciudad y teléfono de envío, y el medio de pago elegido. No guardamos números de tarjeta.</li>
          <li><strong>Libro de Reclamaciones:</strong> los datos que ingreses en la hoja (incluido tu documento de identidad y domicilio).</li>
          <li><strong>Seguridad:</strong> fecha de tu último ingreso y, de forma temporal y solo en memoria, tu dirección IP para limitar intentos de acceso.</li>
          <li><strong>Asistente virtual:</strong> los mensajes y fotos que le envíes se usan solo para responderte en ese momento; las fotos no se guardan.</li>
        </ul>
      </section>
      <section>
        <h2>3. Para qué los usamos</h2>
        <ul>
          <li>Crear y administrar tu cuenta, procesar y entregar tus pedidos, y atenderte (necesario para la relación contractual).</li>
          <li>Atender tus reclamos y quejas, y cumplir obligaciones legales.</li>
          <li>Proteger la tienda contra fraude y accesos no autorizados.</li>
          <li>Enviarte publicidad y ofertas <strong>solo si nos diste tu consentimiento expreso</strong> al registrarte. Puedes retirarlo cuando quieras.</li>
        </ul>
      </section>
      <section>
        <h2>4. Con quién los compartimos</h2>
        <p>
          No vendemos tus datos. Pueden acceder a ellos, solo para prestar el servicio, proveedores que actúan como
          encargados: el servicio de alojamiento de la tienda y de las fotos de producto (Microsoft Azure, cuando la
          tienda se publica en la nube) y, si eliges entrar con Google, Google. Algunos de estos servicios guardan información fuera del Perú
          (transferencia internacional), con medidas de seguridad equivalentes.
        </p>
      </section>
      <section>
        <h2>5. Cuánto tiempo los conservamos</h2>
        <p>
          Los datos de tu cuenta, mientras la tengas activa. Los de pedidos y reclamaciones, el tiempo que exigen
          las normas tributarias y de protección al consumidor. Luego se eliminan o anonimizan.
        </p>
      </section>
      <section>
        <h2>6. Tus derechos</h2>
        <p>
          Puedes ejercer tus derechos de acceso, rectificación, cancelación, oposición (ARCO) y portabilidad, y
          retirar tu consentimiento, escribiendo a {datoEmpresa(EMPRESA.correoPrivacidad)} con tu nombre, una copia
          de tu documento de identidad y tu solicitud. Si no te atendemos, puedes acudir a la Autoridad Nacional
          de Protección de Datos Personales (Ministerio de Justicia y Derechos Humanos).
        </p>
      </section>
      <section>
        <h2>7. Seguridad</h2>
        <p>
          Usamos conexión cifrada, contraseñas protegidas con bcrypt, sesiones firmadas que vencen, límites de
          intentos de acceso y permisos por rol para el personal. Si ocurriera un incidente de seguridad que
          afecte tus datos, lo notificaremos según exige la ley.
        </p>
      </section>
      <section>
        <h2>8. Cookies</h2>
        <p>
          Usamos solo cookies técnicas necesarias: la de tu sesión y las temporales del ingreso con Google. No
          usamos cookies de publicidad ni de seguimiento de terceros.
        </p>
      </section>
      <section>
        <h2>9. Menores de edad</h2>
        <p>
          Para comprar debes ser mayor de edad o contar con autorización de tu padre, madre o tutor.
        </p>
      </section>
      <p>
        Consulta también nuestros <Link href="/terminos">Términos y condiciones</Link>.
      </p>
    </DocumentoLegal>
  );
}

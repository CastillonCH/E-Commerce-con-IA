import type { Metadata } from "next";
import Link from "next/link";
import { APP_CONFIG } from "@/lib/config";
import { EMPRESA, VERSION_DOCUMENTOS_LEGALES, datoEmpresa } from "@/lib/empresa";
import { formatCurrency } from "@/lib/utils";
import { DocumentoLegal } from "@/components/shop/DocumentoLegal";

export const metadata: Metadata = { title: "Términos y condiciones" };

export default function TerminosPage() {
  return (
    <DocumentoLegal titulo="Términos y condiciones" version={VERSION_DOCUMENTOS_LEGALES}>
      <section>
        <h2>1. Quiénes somos</h2>
        <p>
          Esta tienda en línea es operada por {EMPRESA.razonSocial} (en adelante, «{EMPRESA.nombreComercial}»), con
          RUC {datoEmpresa(EMPRESA.ruc)} y domicilio en {datoEmpresa(EMPRESA.domicilio)}. Al crear una cuenta o
          realizar una compra aceptas estos términos. Si no estás de acuerdo, no uses la tienda.
        </p>
      </section>
      <section>
        <h2>2. Tu cuenta</h2>
        <ul>
          <li>Puedes registrarte con tu correo y una contraseña, o con tu cuenta de Google.</li>
          <li>Eres responsable de mantener en reserva tu contraseña y de la actividad de tu cuenta. Si notas un uso no autorizado, avísanos de inmediato.</li>
          <li>Podemos suspender cuentas que se usen para fraude o para afectar la seguridad de la tienda.</li>
        </ul>
      </section>
      <section>
        <h2>3. Precios y pagos</h2>
        <ul>
          <li>Los precios se muestran en soles (S/) e incluyen el IGV. El precio que se cobra es el que figura al confirmar el pedido; el precio lo toma siempre el sistema, nunca el navegador.</li>
          <li>Medios de pago: tarjeta de crédito o débito, Yape o Plin, y pago contra entrega, según lo que se muestre en el checkout.</li>
          <li>Las ofertas tienen el stock y la vigencia que se indican en cada producto.</li>
        </ul>
      </section>
      <section>
        <h2>4. Envíos</h2>
        <p>
          Enviamos a todo el Perú. El envío es gratuito en compras desde {formatCurrency(APP_CONFIG.freeShippingThreshold)}.
          Puedes seguir el estado de tu pedido en <Link href="/perfil/pedidos">Mis pedidos</Link>.
        </p>
      </section>
      <section>
        <h2>5. Cambios y devoluciones</h2>
        <p>
          Tienes 30 días desde la entrega para solicitar un cambio o devolución sin costo, con el producto en su
          empaque original. Esto no reemplaza tus derechos de garantía: todo producto debe ser idóneo y
          corresponder a lo ofrecido, según el Código de Protección y Defensa del Consumidor (Ley N.º 29571).
        </p>
      </section>
      <section>
        <h2>6. Clasificación con inteligencia artificial</h2>
        <p>
          Un sistema de inteligencia artificial sugiere la categoría de los productos y avisa de posibles
          publicaciones repetidas. Las sugerencias dudosas las revisa una persona. Si ves un producto mal
          categorizado o una publicación incorrecta, escríbenos o usa el asistente.
        </p>
      </section>
      <section>
        <h2>7. Reclamos y quejas</h2>
        <p>
          Puedes registrar un reclamo o queja en nuestro{" "}
          <Link href="/libro-de-reclamaciones">Libro de Reclamaciones virtual</Link>. Te responderemos en un plazo
          no mayor a 15 días hábiles. Esto no impide que acudas al INDECOPI.
        </p>
      </section>
      <section>
        <h2>8. Datos personales</h2>
        <p>
          Tratamos tus datos según nuestra <Link href="/privacidad">Política de privacidad</Link>, conforme a la
          Ley N.º 29733 y su reglamento.
        </p>
      </section>
      <section>
        <h2>9. Ley aplicable y cambios</h2>
        <p>
          Estos términos se rigen por las leyes del Perú. Si los modificamos, publicaremos la nueva versión en esta
          página con su fecha; los pedidos ya confirmados se rigen por la versión vigente al momento de la compra.
          Consultas: {datoEmpresa(EMPRESA.correoAtencion)}.
        </p>
      </section>
    </DocumentoLegal>
  );
}

import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { canManageProducts, getSession } from "@/lib/auth";
import { cifrar, descifrar } from "@/lib/cifrado";
import { findUserByEmail, guardarSecretoPendiente, obtenerDatosTotp } from "@/lib/data/users-repo";
import { generarSecretoTotp, uriOtpauth } from "@/lib/totp";
import { DobleFactorPanel } from "@/components/admin/DobleFactorPanel";

export const dynamic = "force-dynamic";

// Fuera de (protected) a propósito, igual que cambiar-clave: ese layout
// manda aquí al personal que todavía no configuró el doble factor.
export default async function DobleFactorPage() {
  const session = await getSession();
  if (!session || !canManageProducts(session.role)) redirect("/admin/login");
  if (session.debeCambiarPassword) redirect("/admin/cambiar-clave");

  const usuario = await findUserByEmail(session.email);
  const datos = usuario ? await obtenerDatosTotp(usuario.id) : null;
  if (!usuario || !datos) redirect("/admin/login");

  const inicio = session.role === "ADMIN" ? "/admin/dashboard" : "/admin/productos";

  if (datos.activado) {
    return (
      <main id="main-content" className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
        <DobleFactorPanel modo="activado" destino={inicio} codigosRestantes={datos.codigosRespaldo.length} />
      </main>
    );
  }

  // Secreto pendiente: se reutiliza si ya se generó (recargar la página no
  // cambia el QR que quizá ya escaneó); si no, se crea uno nuevo.
  let secreto: string;
  if (datos.secretoCifrado) {
    secreto = descifrar(datos.secretoCifrado);
  } else {
    secreto = generarSecretoTotp();
    await guardarSecretoPendiente(usuario.id, cifrar(secreto));
  }
  const qr = await QRCode.toDataURL(uriOtpauth(secreto, usuario.email), { margin: 1, width: 220 });

  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <DobleFactorPanel
        modo="configurar"
        destino={inicio}
        qr={qr}
        secreto={secreto.match(/.{1,4}/g)!.join(" ")}
        obligatorio={Boolean(session.debeConfigurar2fa)}
      />
    </main>
  );
}

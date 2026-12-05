"use client";

import { useState, FormEvent, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { GoogleIcon } from "@/components/shop/GoogleIcon";
import { CaptchaPruebaTrabajo, type SolucionCaptcha } from "@/components/ui/CaptchaPruebaTrabajo";
import { safeRedirect } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";

const ERROR_MESSAGES: Record<string, string> = {
  google_failed:
    "No se pudo completar el ingreso con Google. Intenta de nuevo.",
  google_not_configured:
    "El ingreso con Google todavía no está configurado en este entorno.",
  account_disabled: "Esta cuenta está desactivada. Contacta al administrador de NovaStore.",
  staff_account:
    "Esa cuenta de Google es del personal de NovaStore. Ingresa por el acceso interno.",
  google_otra_cuenta:
    "Ese correo ya está vinculado a otra cuenta de Google. Ingresa con esa cuenta.",
};

function AuthForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const from = safeRedirect(searchParams.get("from"));
  const errorCode = searchParams.get("error");
  const [tab, setTab] = useState<"login" | "register">(
    searchParams.get("tab") === "register" ? "register" : "login",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Registro: aceptar Términos y Privacidad es obligatorio; la publicidad,
  // opcional y expresa (casilla sin marcar por defecto, Ley 29733).
  const [aceptaTerminos, setAceptaTerminos] = useState(false);
  const [aceptaPublicidad, setAceptaPublicidad] = useState(false);
  // CAPTCHA: solo aparece después de varios intentos fallidos.
  const [mostrarCaptcha, setMostrarCaptcha] = useState(false);
  const [captcha, setCaptcha] = useState<SolucionCaptcha | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(
    errorCode ? (ERROR_MESSAGES[errorCode] ?? null) : null,
  );
  // La cuenta existe pero es del personal (admin/catálogo): este login es solo para
  // clientes, así que se le ofrece ir al acceso interno.
  const [esPersonal, setEsPersonal] = useState(errorCode === "staff_account");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    setEsPersonal(false);

    const endpoint = tab === "login" ? "/api/auth/login" : "/api/auth/register";
    const body =
      tab === "login"
        ? { email, password, captcha: captcha ?? undefined }
        : { name, email, password, aceptaTerminos, aceptaPublicidad };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    setIsLoading(false);

    // Un desafío resuelto sirve una sola vez.
    setCaptcha(null);
    setCaptchaKey((k) => k + 1);

    if (!response.ok) {
      const data = await response.json().catch(() => null);
      setError(data?.detail ?? "No se pudo completar la solicitud.");
      setEsPersonal(data?.staff === true);
      if (data?.requiereCaptcha) setMostrarCaptcha(true);
      return;
    }

    router.push(from);
    router.refresh();
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="mx-auto flex w-full max-w-7xl items-center gap-3 px-4 pt-6 sm:px-6">
        <Link
          href="/"
          aria-label="Volver a la tienda"
          className="rounded-full p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <Link
          href="/"
          className="text-2xl font-extrabold tracking-tight text-slate-900"
        >
          Nova<span className="text-brand">Store</span>
        </Link>
      </header>

      <main
        id="main-content"
        className="flex flex-1 justify-center px-4 pt-12 pb-10 sm:pt-20"
      >
        <div className="w-full max-w-sm">
          <div className="mb-6 flex rounded-full bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setTab("login")}
              className={cn(
                "flex-1 rounded-full py-2 text-sm font-semibold transition-colors",
                tab === "login"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600",
              )}
            >
              Iniciar sesión
            </button>
            <button
              type="button"
              onClick={() => setTab("register")}
              className={cn(
                "flex-1 rounded-full py-2 text-sm font-semibold transition-colors",
                tab === "register"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600",
              )}
            >
              Crear cuenta
            </button>
          </div>

          <div key={tab} className="animate-[fade-in_0.2s_ease-out]">
            <h1 className="mb-1 text-2xl font-bold text-slate-900">
              {tab === "login" ? "Bienvenido de vuelta" : "Crea tu cuenta"}
            </h1>
            <p className="mb-6 text-sm text-slate-500">
              {tab === "login"
                ? "Ingresa para continuar tu compra."
                : "Regístrate para comprar, guardar tus direcciones y ver tus pedidos."}
            </p>
          </div>

          <a
            href={`/api/auth/google?from=${encodeURIComponent(from)}`}
            className="flex w-full items-center justify-center gap-3 rounded-full border border-slate-300 py-2.5 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-50"
          >
            <GoogleIcon className="h-5 w-5" />
            Continuar con Google
          </a>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200" />
            <span className="text-xs text-slate-500">o con tu correo</span>
            <div className="h-px flex-1 bg-slate-200" />
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                {error}
                {esPersonal && (
                  <Link
                    href="/admin/login"
                    className="mt-1 block font-semibold underline underline-offset-2"
                  >
                    Ir al acceso interno
                  </Link>
                )}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {tab === "register" && (
              <div className="animate-[fade-up_0.25s_ease-out_backwards]">
                <Label htmlFor="name">Nombre</Label>
                <Input
                  id="name"
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Tu nombre"
                />
              </div>
            )}
            <div>
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="tucorreo@ejemplo.com"
              />
            </div>
            <div>
              <Label htmlFor="password">Contraseña</Label>
              <Input
                id="password"
                type="password"
                required
                minLength={tab === "register" ? 8 : 1}
                maxLength={tab === "register" ? 72 : 200}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
              />
            </div>

            {tab === "register" && (
              <div className="flex flex-col gap-2 text-xs text-slate-600">
                <label className="flex items-start gap-2">
                  <input
                    id="aceptaTerminos"
                    type="checkbox"
                    required
                    checked={aceptaTerminos}
                    onChange={(event) => setAceptaTerminos(event.target.checked)}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>
                    Acepto los{" "}
                    <Link href="/terminos" className="font-medium text-brand underline underline-offset-2">Términos y condiciones</Link>{" "}
                    y la{" "}
                    <Link href="/privacidad" className="font-medium text-brand underline underline-offset-2">Política de privacidad</Link>.
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    id="aceptaPublicidad"
                    type="checkbox"
                    checked={aceptaPublicidad}
                    onChange={(event) => setAceptaPublicidad(event.target.checked)}
                    className="mt-0.5 h-4 w-4"
                  />
                  <span>Quiero recibir ofertas y novedades de NovaStore por correo (opcional).</span>
                </label>
              </div>
            )}

            {tab === "login" && mostrarCaptcha && (
              <CaptchaPruebaTrabajo key={captchaKey} onResuelto={setCaptcha} />
            )}

            <Button
              type="submit"
              disabled={isLoading || (tab === "login" && mostrarCaptcha && !captcha)}
              className="mt-1 w-full"
            >
              {isLoading
                ? "Procesando..."
                : tab === "login"
                  ? "Ingresar"
                  : "Crear cuenta"}
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500">
            Al continuar con Google aceptas nuestros{" "}
            <Link href="/terminos" className="underline underline-offset-2">Términos</Link> y nuestra{" "}
            <Link href="/privacidad" className="underline underline-offset-2">Política de privacidad</Link>.
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <AuthForm />
    </Suspense>
  );
}

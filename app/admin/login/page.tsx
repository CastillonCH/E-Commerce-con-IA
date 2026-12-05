"use client";

import { useState, FormEvent, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldCheck, ArrowLeft, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import { CaptchaPruebaTrabajo, type SolucionCaptcha } from "@/components/ui/CaptchaPruebaTrabajo";
import { APP_CONFIG } from "@/lib/config";
import { safeRedirect } from "@/lib/safe-redirect";
import { cn } from "@/lib/utils";

interface RespuestaLogin {
  role?: "ADMIN" | "CATALOGO";
  debeCambiarPassword?: boolean;
  debeConfigurar2fa?: boolean;
  requiere2fa?: boolean;
  requiereCaptcha?: boolean;
  reiniciar?: boolean;
  detail?: string;
}

function StaffLoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const from = safeRedirect(searchParams.get("from"), "/admin/dashboard");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [codigo, setCodigo] = useState("");
  const [paso, setPaso] = useState<"password" | "codigo">("password");
  const [usarRespaldo, setUsarRespaldo] = useState(false);
  const [mostrarCaptcha, setMostrarCaptcha] = useState(false);
  const [captcha, setCaptcha] = useState<SolucionCaptcha | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function entrar(data: RespuestaLogin) {
    const destino = data.role === "ADMIN" ? from : "/admin/productos";
    router.push(
      data.debeCambiarPassword
        ? `/admin/cambiar-clave?from=${encodeURIComponent(destino)}`
        : data.debeConfigurar2fa
          ? "/admin/doble-factor"
          : destino,
    );
    router.refresh();
  }

  async function enviarPassword(event: FormEvent) {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    const response = await fetch("/api/auth/staff-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, captcha: captcha ?? undefined }),
    });
    setIsLoading(false);
    const data = ((await response.json().catch(() => null)) ?? {}) as RespuestaLogin;

    // Un desafío resuelto sirve una sola vez: se pide otro para el siguiente intento.
    setCaptcha(null);
    setCaptchaKey((k) => k + 1);
    if (data.requiereCaptcha) setMostrarCaptcha(true);

    if (!response.ok) {
      setError(data.detail ?? "No se pudo iniciar sesión.");
      return;
    }
    if (data.requiere2fa) {
      setPaso("codigo");
      return;
    }
    entrar(data);
  }

  async function enviarCodigo(event: FormEvent) {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    const response = await fetch("/api/auth/staff-2fa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo }),
    });
    setIsLoading(false);
    const data = ((await response.json().catch(() => null)) ?? {}) as RespuestaLogin;
    if (!response.ok) {
      setError(data.detail ?? "Código incorrecto.");
      setCodigo("");
      if (data.reiniciar || response.status === 429) {
        setPaso("password");
        setPassword("");
      }
      return;
    }
    entrar(data);
  }

  return (
    <main
      id="main-content"
      className="flex min-h-screen items-center justify-center bg-slate-100 px-4"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <Link
          href="/"
          className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Volver a la tienda
        </Link>

        <div className="mb-6 flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              {APP_CONFIG.storeName}
            </p>
            <p className="text-xs text-slate-500">Acceso interno</p>
          </div>
        </div>

        {paso === "password" ? (
          <form onSubmit={enviarPassword} className="flex flex-col gap-4">
            <div>
              <Label htmlFor="email">Email corporativo</Label>
              <Input
                id="email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="nombre@novastore.pe"
              />
            </div>
            <div>
              <Label htmlFor="password">Contraseña</Label>
              <Input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
              />
            </div>

            {mostrarCaptcha && <CaptchaPruebaTrabajo key={captchaKey} onResuelto={setCaptcha} />}

            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}

            <Button
              type="submit"
              variant="dark"
              disabled={isLoading || (mostrarCaptcha && !captcha)}
              className={cn("mt-1 w-full")}
            >
              {isLoading ? "Ingresando..." : "Ingresar"}
            </Button>
          </form>
        ) : (
          <form onSubmit={enviarCodigo} className="flex flex-col gap-4">
            <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
              {usarRespaldo
                ? "Escribe uno de tus códigos de respaldo (formato XXXX-XXXX). Cada uno sirve una sola vez."
                : "Abre tu app de autenticación y escribe el código de 6 dígitos de NovaStore."}
            </div>
            <div>
              <Label htmlFor="codigo">{usarRespaldo ? "Código de respaldo" : "Código de verificación"}</Label>
              <Input
                id="codigo"
                required
                autoFocus
                autoComplete="one-time-code"
                inputMode={usarRespaldo ? "text" : "numeric"}
                maxLength={usarRespaldo ? 9 : 6}
                value={codigo}
                onChange={(event) =>
                  setCodigo(usarRespaldo ? event.target.value.toUpperCase() : event.target.value.replace(/\D/g, ""))
                }
                placeholder={usarRespaldo ? "ABCD-EF23" : "123456"}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <Button type="submit" variant="dark" disabled={isLoading} className="w-full">
              {isLoading ? "Verificando..." : "Verificar"}
            </Button>
            <button
              type="button"
              onClick={() => { setUsarRespaldo((v) => !v); setCodigo(""); setError(null); }}
              className="text-xs font-medium text-brand hover:underline"
            >
              {usarRespaldo ? "Usar el código de la app" : "No tengo mi celular: usar un código de respaldo"}
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-xs text-slate-500">
          ¿Eres cliente?{" "}
          <Link
            href="/login"
            className="font-medium text-brand hover:underline"
          >
            Ingresa aquí
          </Link>
        </p>
      </div>
    </main>
  );
}

export default function StaffLoginPage() {
  return (
    <Suspense>
      <StaffLoginForm />
    </Suspense>
  );
}

"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, KeyRound, ShieldCheck, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Input";
import {
  confirmarDobleFactorAction,
  regenerarCodigosAction,
} from "@/app/admin/doble-factor/actions";

type Props =
  | { modo: "configurar"; destino: string; qr: string; secreto: string; obligatorio: boolean }
  | { modo: "activado"; destino: string; codigosRestantes: number };

function CodigosRespaldo({ codigos, destino }: { codigos: string[]; destino: string }) {
  const router = useRouter();
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-emerald-700">
        <CheckCircle2 className="h-5 w-5" />
        <p className="font-semibold">Doble factor activado</p>
      </div>
      <p className="text-sm text-slate-600">
        Guarda estos <strong>códigos de respaldo</strong> en un lugar seguro. Cada uno sirve <strong>una sola vez</strong> para
        entrar si pierdes tu celular. No se volverán a mostrar.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-lg bg-slate-900 p-4 font-mono text-sm text-white" data-testid="codigos-respaldo">
        {codigos.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <Button
        type="button"
        variant="outline"
        onClick={async () => {
          await navigator.clipboard.writeText(codigos.join("\n"));
          setCopiado(true);
        }}
      >
        <Copy className="h-4 w-4" /> {copiado ? "Copiados" : "Copiar códigos"}
      </Button>
      <Button type="button" variant="dark" onClick={() => { router.push(destino); router.refresh(); }}>
        Ya los guardé, ir al panel
      </Button>
    </div>
  );
}

export function DobleFactorPanel(props: Props) {
  const [codigo, setCodigo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codigos, setCodigos] = useState<string[] | null>(null);

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    setEnviando(true);
    setError(null);
    const resultado =
      props.modo === "configurar" ? await confirmarDobleFactorAction(codigo) : await regenerarCodigosAction(codigo);
    setEnviando(false);
    if (!resultado.success) {
      setError(resultado.error ?? "No se pudo verificar el código.");
      return;
    }
    setCodigos(resultado.codigosRespaldo ?? []);
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="mb-5 flex items-center gap-2">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
          <ShieldCheck className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-base font-semibold text-slate-900">Doble factor (2FA)</h1>
          <p className="text-xs text-slate-500">Código de Google Authenticator u otra app</p>
        </div>
      </div>

      {codigos ? (
        <CodigosRespaldo codigos={codigos} destino={props.destino} />
      ) : props.modo === "configurar" ? (
        <form onSubmit={enviar} className="flex flex-col gap-4">
          {props.obligatorio && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Para proteger el panel, el personal de NovaStore debe activar el doble factor antes de continuar.
            </p>
          )}
          <ol className="flex flex-col gap-2 text-sm text-slate-700">
            <li className="flex gap-2"><Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-brand" />1. Instala Google Authenticator, Microsoft Authenticator o Authy en tu celular.</li>
            <li className="flex gap-2"><KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand" />2. En la app, agrega una cuenta y escanea este código QR.</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL generada en el servidor */}
          <img src={props.qr} alt="Código QR para la app de autenticación" width={220} height={220} className="mx-auto rounded-lg border border-slate-200" />
          <p className="text-center text-xs text-slate-500">
            ¿No puedes escanearlo? Escribe esta clave en la app:
            <br />
            <code className="mt-1 inline-block rounded bg-slate-100 px-2 py-1 font-mono text-sm text-slate-900" data-testid="secreto-2fa">{props.secreto}</code>
          </p>
          <div>
            <Label htmlFor="codigo">3. Escribe el código de 6 dígitos que muestra la app</Label>
            <Input id="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} placeholder="123456" required />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <Button type="submit" variant="dark" disabled={enviando || codigo.length !== 6}>
            {enviando ? "Verificando..." : "Activar doble factor"}
          </Button>
        </form>
      ) : (
        <form onSubmit={enviar} className="flex flex-col gap-4">
          <p className="flex items-center gap-2 text-sm text-emerald-700">
            <CheckCircle2 className="h-4 w-4" /> Tu cuenta tiene el doble factor activado.
          </p>
          <p className="text-sm text-slate-600">
            Te quedan <strong>{props.codigosRestantes}</strong> códigos de respaldo. Si se te acaban o los perdiste, genera
            otros nuevos (los anteriores dejarán de funcionar). Si perdiste tu celular, pide a un administrador que
            restablezca tu doble factor desde «Personal».
          </p>
          <div>
            <Label htmlFor="codigo">Código actual de tu app</Label>
            <Input id="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo}
              onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ""))} placeholder="123456" required />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <Button type="submit" variant="outline" disabled={enviando || codigo.length !== 6}>
            {enviando ? "Verificando..." : "Generar códigos de respaldo nuevos"}
          </Button>
          <Link href={props.destino} className="text-center text-sm font-medium text-brand hover:underline">Volver al panel</Link>
        </form>
      )}
    </div>
  );
}

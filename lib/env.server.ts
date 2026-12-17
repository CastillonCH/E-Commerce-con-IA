import "server-only";
import { z } from "zod";

const serverEnvSchema = z.object({
  AUTH_SECRET: z
    .string()
    .min(32, "AUTH_SECRET debe tener al menos 32 caracteres"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  AI_SERVICE_URL: z.string().url().optional(),
  AI_API_KEY: z.string().optional(),
  REVIEW_POLICY: z.enum(["todos", "umbral"]).default("todos"),
  REVIEW_THRESHOLD: z.coerce.number().min(0).max(1).default(0.75),
  MODO_CATALOGO: z.enum(["asistido", "experimento"]).default("asistido"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function getServerEnv(): ServerEnv {
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `Variable de entorno inválida (${issue.path.join(".")}): ${issue.message}. Revisa .env.local (ver .env.example).`,
    );
  }
  return parsed.data;
}

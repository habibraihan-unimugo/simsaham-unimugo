import { engineUrl } from "../env";
import { supabaseBrowser } from "../supabase/client";

export type Command =
  | { action: "START" | "RESUME" | "PAUSE" | "STEP" | "END" | "ARCHIVE" }
  | { action: "SET_SPEED"; speed: number }
  | { action: "RESET"; clearHistory: boolean };

/** Mengirim perintah dosen ke engine. Melempar Error dengan pesan yang siap ditampilkan. */
export async function sendCommand(sessionId: string, command: Command): Promise<void> {
  const { data } = await supabaseBrowser().auth.getSession();
  let response: Response;
  try {
    response = await fetch(`${engineUrl()}/sessions/${sessionId}/control`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session?.access_token ?? ""}` },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("Mesin simulasi tidak dapat dihubungi. Periksa apakah layanannya berjalan.");
  }
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "Perintah gagal dijalankan.");
  }
}

// Shared request plumbing for providers whose models disagree about which
// parameters they accept.

// Reasoning tokens count against the output cap on current Claude and GPT
// models, so a 1024-token persona can spend everything thinking and say
// nothing. Always at least doubles the ask, so /api/chat's empty-turn retry
// (which passes a bigger maxTokens) still gets a bigger budget here.
export function thinkingTokenBudget(maxTokens?: number): number {
  return Math.max(4096, (maxTokens ?? 1024) * 2);
}

// POSTs a JSON body. When the API answers 400 and names one of the `optional`
// parameters, drops that parameter and tries again. `optional` maps each body
// key to a pattern that recognises it in the error message.
export async function postDroppingRejected(
  providerName: string,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  optional: Record<string, RegExp>
): Promise<Response> {
  const payload = { ...body };

  while (true) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(payload),
    });
    if (res.ok) return res;

    const { message, param } = await readError(res);
    const sent = Object.keys(optional).filter((key) => key in payload);
    const rejected =
      res.status === 400
        ? sent.find((key) => key === param) ?? sent.find((key) => optional[key].test(message))
        : undefined;

    if (!rejected) {
      throw new Error(`${providerName} error: ${res.status}${message ? ` ${message}` : ""}`);
    }
    delete payload[rejected];
  }
}

async function readError(res: Response): Promise<{ message: string; param?: string }> {
  const text = await res.text().catch(() => "");
  try {
    const { error } = JSON.parse(text);
    if (typeof error === "string") return { message: error };
    return { message: error?.message ?? text.slice(0, 300), param: error?.param ?? undefined };
  } catch {
    return { message: text.slice(0, 300) };
  }
}

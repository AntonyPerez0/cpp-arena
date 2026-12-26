// Packs text into a short, URL-safe string (deflate + base64url), for links that carry data
// in the address: progress transfer links and shared playground code.
const toB64url = (bytes: Uint8Array) => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(data: Uint8Array, stream: CompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

/** The most a link may unpack to, in bytes. A short link can unpack to gigabytes, which would freeze the page. */
export const MAX_SHARED_BYTES = 1_000_000; // a Playground program and its input
export const MAX_TRANSFER_BYTES = 5_000_000; // progress, without saved code

/** Packs text; throws when it's too big for unpackText to accept. */
export async function packText(text: string, limit: number): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > limit) throw new Error("too big");
  return toB64url(await pipe(bytes, new CompressionStream("deflate-raw")));
}

/** Unpacks packText's output. Throws when it's damaged, or as soon as it's more than `limit` bytes. */
export async function unpackText(packed: string, limit: number): Promise<string> {
  const reader = new Blob([fromB64url(packed) as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.length;
    if (size > limit) {
      void reader.cancel().catch(() => {});
      throw new Error("too big");
    }
    text += decoder.decode(value, { stream: true });
  }
}

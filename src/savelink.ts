/**
 * A save packed into a link, so a player can carry on in another browser or on a phone.
 * There is no server: the whole save is in the address, compressed. It is a snapshot taken
 * when the link is copied, not a sync.
 */
const toB64 = (bytes: Uint8Array) => {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (code: string) => Uint8Array.from(atob(code.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const through = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

/** 'z' + deflated JSON where the browser can compress, otherwise 'j' + plain JSON. */
export async function packSave(save: unknown): Promise<string> {
  const raw = new TextEncoder().encode(JSON.stringify(save));
  try {
    return 'z' + toB64(await through(raw, new CompressionStream('deflate-raw')));
  } catch {
    return 'j' + toB64(raw);
  }
}

/** The object a link carries, or null if the link is damaged. What is in it still has to be checked. */
export async function unpackSave(code: string): Promise<unknown> {
  try {
    if (code.length > 400_000) return null;
    const bytes = fromB64(code.slice(1));
    const raw = code[0] === 'z' ? await through(bytes, new DecompressionStream('deflate-raw')) : code[0] === 'j' ? bytes : null;
    if (!raw || raw.length > 2_000_000) return null;
    return JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return null;
  }
}

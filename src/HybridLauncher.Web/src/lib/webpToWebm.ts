// Client-side full-resolution animated WebP -> GPU-decoded WebM (VP9/VP8) transcoder
// using Chromium WebCodecs (ImageDecoder + VideoEncoder) and a minimal EBML/WebM muxer.
// Converts heavy 20-55 MB CPU-decoded animated WebPs into crisp 2-4 MB full-res .webm videos.

interface EncodedFrame {
  data: Uint8Array;
  tsMs: number;
  key: boolean;
}

function writeVintSize(size: number): Uint8Array {
  if (size < 0x7f) return new Uint8Array([0x80 | size]);
  if (size < 0x3fff) return new Uint8Array([0x40 | (size >> 8), size & 0xff]);
  if (size < 0x1fffff) return new Uint8Array([0x20 | (size >> 16), (size >> 8) & 0xff, size & 0xff]);
  return new Uint8Array([0x10 | (size >>> 24), (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff]);
}

function writeUint(val: number): Uint8Array {
  if (val <= 0xff) return new Uint8Array([val]);
  if (val <= 0xffff) return new Uint8Array([(val >>> 8) & 0xff, val & 0xff]);
  if (val <= 0xffffff) return new Uint8Array([(val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff]);
  return new Uint8Array([(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff]);
}

function writeFloat64(val: number): Uint8Array {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, val, false);
  return b;
}

function writeAscii(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0x7f;
  return b;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function ebmlEl(idBytes: number[], payload: Uint8Array): Uint8Array {
  return concatBytes([new Uint8Array(idBytes), writeVintSize(payload.length), payload]);
}

function muxWebm(frames: EncodedFrame[], width: number, height: number, durationMs: number, codecId: "V_VP9" | "V_VP8"): Uint8Array {
  const header = ebmlEl([0x1a, 0x45, 0xdf, 0xa3], concatBytes([
    ebmlEl([0x42, 0x86], writeUint(1)),
    ebmlEl([0x42, 0xf7], writeUint(1)),
    ebmlEl([0x42, 0xf2], writeUint(4)),
    ebmlEl([0x42, 0xf3], writeUint(8)),
    ebmlEl([0x42, 0x82], writeAscii("webm")),
    ebmlEl([0x42, 0x87], writeUint(4)),
    ebmlEl([0x42, 0x85], writeUint(2)),
  ]));

  const info = ebmlEl([0x15, 0x49, 0xa9, 0x66], concatBytes([
    ebmlEl([0x2a, 0xd7, 0xb1], writeUint(1_000_000)),
    ebmlEl([0x44, 0x89], writeFloat64(Math.max(1, durationMs))),
    ebmlEl([0x4d, 0x80], writeAscii("HL")),
    ebmlEl([0x57, 0x41], writeAscii("HL")),
  ]));

  const videoEl = ebmlEl([0xe0], concatBytes([
    ebmlEl([0xb0], writeUint(width)),
    ebmlEl([0xba], writeUint(height)),
  ]));

  const trackEntry = ebmlEl([0xae], concatBytes([
    ebmlEl([0xd7], writeUint(1)),
    ebmlEl([0x73, 0xc5], writeUint(1)),
    ebmlEl([0x83], writeUint(1)),
    ebmlEl([0x86], writeAscii(codecId)),
    videoEl,
  ]));

  const tracks = ebmlEl([0x16, 0x54, 0xae, 0x6b], trackEntry);

  const clusters: Uint8Array[] = [];
  let clusterStart = 0;
  let blocks: Uint8Array[] = [];

  const flushCluster = () => {
    if (!blocks.length) return;
    clusters.push(ebmlEl([0x1f, 0x43, 0xb6, 0x75], concatBytes([
      ebmlEl([0xe7], writeUint(clusterStart)),
      ...blocks,
    ])));
    blocks = [];
  };

  for (const f of frames) {
    const rel = f.tsMs - clusterStart;
    if (blocks.length > 0 && (f.key || rel > 30_000 || rel < 0)) {
      flushCluster();
      clusterStart = f.tsMs;
    } else if (blocks.length === 0) {
      clusterStart = f.tsMs;
    }
    const dt = Math.max(-32768, Math.min(32767, f.tsMs - clusterStart));
    const hdr = new Uint8Array(4);
    hdr[0] = 0x81; // Track 1 VINT
    hdr[1] = (dt >> 8) & 0xff;
    hdr[2] = dt & 0xff;
    hdr[3] = f.key ? 0x80 : 0x00;
    blocks.push(ebmlEl([0xa3], concatBytes([hdr, f.data])));
  }
  flushCluster();

  const segment = ebmlEl([0x18, 0x53, 0x80, 0x67], concatBytes([info, tracks, ...clusters]));
  return concatBytes([header, segment]);
}

function toBase64(bytes: Uint8Array): string {
  let out = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    out += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(out);
}

/**
 * Fetches an animated WebP from hl.files and transcodes it at full resolution (capped at maxWidth, even dims)
 * into a crisp GPU-decodable WebM video, returning base64 bytes or null if unsupported / not animated.
 */
export async function transcodeWebpToWebmBase64(url: string, maxWidth: number): Promise<string | null> {
  if (typeof ImageDecoder === "undefined" || typeof VideoEncoder === "undefined") return null;

  const resp = await fetch(url);
  if (!resp.ok) return null;
  const rawMime = resp.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ?? "";
  const mime = rawMime === "image/gif" || rawMime === "image/png" || rawMime === "image/webp" ? rawMime : "image/webp";
  if (typeof ImageDecoder.isTypeSupported === "function" && !(await ImageDecoder.isTypeSupported(mime).catch(() => false))) {
    return null;
  }
  const buf = await resp.arrayBuffer();

  const decoder = new ImageDecoder({ data: buf, type: mime });
  try {
    await decoder.tracks.ready;
    const track = decoder.tracks.selectedTrack;
    if (!track || track.frameCount <= 1) return null;

    const first = await decoder.decode({ frameIndex: 0 });
    const srcW = first.image.displayWidth || first.image.codedWidth;
    const srcH = first.image.displayHeight || first.image.codedHeight;
    first.image.close();

    const scale = srcW > maxWidth ? maxWidth / srcW : 1;
    // Align dimensions to multiples of 16 so Windows D3D11/DXVA NV12 video decoding never leaks green stride padding.
    const outW = Math.max(16, Math.round((srcW * scale) / 16) * 16);
    const outH = Math.max(16, Math.round((srcH * scale) / 16) * 16);

    const targetBps = Math.min(28_000_000, Math.max(10_000_000, Math.round(outW * outH * 14)));
    const vp9Cfg: VideoEncoderConfig = {
      codec: "vp09.00.41.08",
      width: outW,
      height: outH,
      bitrate: targetBps,
      bitrateMode: "variable",
      latencyMode: "quality",
      framerate: 30,
    };
    const vp8Cfg: VideoEncoderConfig = {
      codec: "vp8",
      width: outW,
      height: outH,
      bitrate: Math.min(22_000_000, targetBps),
      bitrateMode: "variable",
      framerate: 30,
    };

    let cfg = vp9Cfg;
    let codecId: "V_VP9" | "V_VP8" = "V_VP9";
    const vp9Sup = await VideoEncoder.isConfigSupported(vp9Cfg).catch(() => ({ supported: false }));
    if (!vp9Sup.supported) {
      const vp8Sup = await VideoEncoder.isConfigSupported(vp8Cfg).catch(() => ({ supported: false }));
      if (!vp8Sup.supported) return null;
      cfg = vp8Cfg;
      codecId = "V_VP8";
    }

    const encoded: EncodedFrame[] = [];
    let encError: unknown = null;
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        encoded.push({
          data,
          tsMs: Math.round(chunk.timestamp / 1000),
          key: chunk.type === "key",
        });
      },
      error: (err) => { encError = err; },
    });
    encoder.configure(cfg);

    // Always composite onto an opaque black canvas to avoid alpha/dispose artifacts and green YUV macroblock borders.
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    let tsUs = 0;
    const count = Math.min(track.frameCount, 600);
    for (let i = 0; i < count; i++) {
      if (encError) break;
      const res = await decoder.decode({ frameIndex: i });
      const durUs = Math.max(16_667, res.image.duration ?? 33_333);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(res.image, 0, 0, outW, outH);
      res.image.close();
      const vf = new VideoFrame(canvas, { timestamp: tsUs, duration: durUs });
      encoder.encode(vf, { keyFrame: i === 0 || i % 60 === 0 });
      vf.close();
      tsUs += durUs;
      // Backpressure guard so we never spike RAM on huge 4K animations.
      while (encoder.encodeQueueSize > 12 && !encError) {
        await new Promise((r) => setTimeout(r, 8));
      }
    }

    await encoder.flush();
    encoder.close();
    if (encError || encoded.length < 2) return null;

    const webm = muxWebm(encoded, outW, outH, Math.round(tsUs / 1000), codecId);
    return toBase64(webm);
  } finally {
    decoder.close();
  }
}

import { createHash } from 'node:crypto';

/**
 * Generator acak yang sepenuhnya ditentukan oleh kuncinya. Karena kunci memuat nomor
 * tick, tidak ada state RNG yang perlu disimpan: engine yang di-restart pada tick ke-N
 * menghasilkan tick N+1 yang sama persis seperti bila tidak pernah mati.
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(...key: (string | number)[]) {
    const h = createHash('sha256').update(key.join('|')).digest();
    this.a = h.readUInt32LE(0);
    this.b = h.readUInt32LE(4);
    this.c = h.readUInt32LE(8);
    this.d = h.readUInt32LE(12);
  }

  /** Seragam pada [0, 1) - algoritma sfc32. */
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = ((this.c << 21) | (this.c >>> 11)) + t;
    this.c |= 0;
    return (t >>> 0) / 4_294_967_296;
  }

  /** Normal baku (Box-Muller). */
  normal(): number {
    return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next());
  }
}

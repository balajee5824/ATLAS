const META_DELIMITER_RE = /\r?\n?\s*-{2,}\s*_?ATLAS[_\s-]*META_?\s*-{2,}/i;
const TRAILING_GUARD_CHARS = 28;

/**
 * Splits a streaming Gemini response into visible Markdown answer chunks and
 * the trailing `---ATLAS_META---` metadata block so the raw delimiter or JSON
 * payload never flashes in the UI while tokens stream incrementally.
 */
export class MetaStreamSplitter {
  private pending = '';
  private rawBuffer = '';
  private emittedVisible = '';
  private inMeta = false;

  push(chunk: string, onVisibleDelta: (delta: string) => void): void {
    if (!chunk) return;
    this.rawBuffer += chunk;
    if (this.inMeta) return;

    this.pending += chunk;

    const match = this.pending.match(META_DELIMITER_RE);
    if (match && match.index !== undefined) {
      const visiblePrefix = this.pending.slice(0, match.index);
      if (visiblePrefix) {
        this.emittedVisible += visiblePrefix;
        onVisibleDelta(visiblePrefix);
      }
      this.pending = '';
      this.inMeta = true;
      return;
    }

    // Only hold back a short tail if it could be the beginning of "---ATLAS_META---"
    const tailStart = Math.max(0, this.pending.length - TRAILING_GUARD_CHARS);
    const tail = this.pending.slice(tailStart);
    const possibleStartOffset = tail.search(/[\r\n-]/);

    if (possibleStartOffset === -1) {
      // Safe to flush the entire pending buffer immediately (zero buffering delay)
      this.emittedVisible += this.pending;
      onVisibleDelta(this.pending);
      this.pending = '';
      return;
    }

    const safeCut = tailStart + possibleStartOffset;
    if (safeCut > 0) {
      const safePart = this.pending.slice(0, safeCut);
      this.emittedVisible += safePart;
      onVisibleDelta(safePart);
      this.pending = this.pending.slice(safeCut);
    }
  }

  finish(onVisibleDelta: (delta: string) => void): {
    fullRawText: string;
    visibleText: string;
  } {
    if (!this.inMeta && this.pending) {
      const match = this.pending.match(META_DELIMITER_RE);
      const remaining = match && match.index !== undefined ? this.pending.slice(0, match.index) : this.pending;
      if (remaining) {
        this.emittedVisible += remaining;
        onVisibleDelta(remaining);
      }
      this.pending = '';
    }
    return {
      fullRawText: this.rawBuffer,
      visibleText: this.emittedVisible.trim(),
    };
  }
}

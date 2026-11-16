import { createHash } from 'crypto';

export class CanonicalJsonHasher {
  /**
   * Sorts object keys recursively to produce a deterministic, canonical JSON representation.
   */
  static canonicalize(obj: unknown): string {
    if (obj === null || typeof obj !== 'object') {
      return JSON.stringify(obj);
    }

    if (Array.isArray(obj)) {
      return `[${obj.map(item => CanonicalJsonHasher.canonicalize(item)).join(',')}]`;
    }

    const record = obj as Record<string, unknown>;
    const sortedKeys = Object.keys(record).sort();
    const pairs = sortedKeys.map(key => {
      const val = CanonicalJsonHasher.canonicalize(record[key]);
      return `"${key}":${val}`;
    });

    return `{${pairs.join(',')}}`;
  }

  /**
   * Generates a SHA-256 hash from a canonicalized payload object.
   */
  static hash(payload: unknown): string {
    const canonicalJson = this.canonicalize(payload);
    return createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
  }
}


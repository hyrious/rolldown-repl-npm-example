export async function downloadAndExtractNpmPackage(spec: string) {
  // 1. Resolve package version.
  let i = spec.indexOf('@', 1)
  let name: string, version: string
  if (i > 0) {
    name = spec.slice(0, i)
    version = spec.slice(i + 1)
  } else {
    name = spec
    version = 'latest'
  }
  let resolved = await fetch(`https://data.jsdelivr.com/v1/packages/npm/${name}/resolved?specifier=${version}`).then(r => r.json())
  version = resolved.version
  if (!version) {
    throw new Error(`Cannot resolve package: ${spec}`)
  }

  // 2. Download package tarball.
  console.log('Downloading', `${name}@${version}`)
  let url = `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`
  let response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Cannot download package: ${spec} (${response.status} ${response.statusText})`)
  }
  let data = await response.bytes() // Chrome 132+, Safari 18+

  // 3. Extract tarball.
  if (data[0] === 0x1f && data[1] === 0x8b) {
    data = await inflate(data);
  }

  const files: { -readonly [P in keyof ITarball]: ITarball[P] } = Object.create(null);
  const str = (i: number, n: number) => String.fromCharCode(...data.subarray(i, i + n)).replace(/\0.*$/, '');

  let offset = 0;
  while (offset < data.length) {
    const name = normalize(str(offset, 100));
    const mode = Number.parseInt(str(offset + 100, 8), 8);
    const size = Number.parseInt(str(offset + 124, 12), 8);
    offset += 512;
    if (Number.isInteger(size)) {
      const content = data.subarray(offset, offset + size);
      files[name] = new FileEntry(mode, content);
      offset += size + 511 & ~511;
    }
  }

  return { name, version, files };
}

export interface IFileEntry {
  readonly mode: number;
  readonly content: Uint8Array;
  readonly text: string | undefined;
}

class FileEntry implements IFileEntry {
  constructor(readonly mode: number, readonly content: Uint8Array) { }
  private _text: 0 | string | undefined = 0;
  get text(): string | undefined {
    if (this._text !== 0) {
      return this._text;
    } else {
      if (isBinary(this.content)) { this._text = undefined; }
      else { this._text = decode(this.content); }
      return this._text;
    }
  }
}

export interface ITarball {
  readonly [path: string]: IFileEntry;
}

const packagePrefix = 'package/';

function normalize(path: string): string {
  path = path.replace(/\\+/g, '/').replace(/^\.\/|^\./, '');
  if (path.startsWith(packagePrefix)) { path = path.slice(packagePrefix.length); }
  return path;
}

function isBinary(buffer: Uint8Array): boolean {
  buffer = buffer.subarray(0, Math.min(8000, buffer.byteLength));
  return Array.prototype.indexOf.call(buffer, 0) >= 0;
}

let textDecoder: TextDecoder | undefined;
export function decode(buffer: Uint8Array): string {
  if (!textDecoder) { textDecoder = new TextDecoder(); }
  return textDecoder.decode(buffer);
}

function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  writer.write(data);
  writer.close();
  return new Response(ds.readable).bytes();
}

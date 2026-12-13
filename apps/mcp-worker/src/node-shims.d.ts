declare module 'node:fs' {
  export function existsSync(path: string): boolean;
  export function readFileSync(path: string, encoding: 'utf8'): string;
}

declare module 'node:path' {
  export function dirname(path: string): string;
  export function resolve(...paths: string[]): string;
}

declare module 'node:url' {
  export function fileURLToPath(url: string): string;
}

declare module 'node:readline' {
  export interface Interface {
    on(event: 'line', listener: (line: string) => void): this;
    on(event: 'close', listener: () => void): this;
  }
  export function createInterface(options: {
    input: unknown;
    terminal?: boolean;
  }): Interface;
}

declare const process: {
  env: Record<string, string | undefined>;
  stdin: unknown;
  stdout: { write(chunk: string): boolean };
  stderr: { write(chunk: string): boolean };
  exit(code?: number): never;
};

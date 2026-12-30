declare module 'pg' {
  export interface PoolConfig {
    connectionString?: string;
    host?: string;
    port?: number;
    user?: string;
    password?: string;
    database?: string;
    max?: number;
    idleTimeoutMillis?: number;
    connectionTimeoutMillis?: number;
    ssl?: boolean | Record<string, unknown>;
  }

  export interface QueryResultRow {
    [column: string]: unknown;
  }

  export interface FieldDef {
    name: string;
    dataTypeID: number;
  }

  export interface QueryResult<R extends QueryResultRow = QueryResultRow> {
    command: string;
    rowCount: number | null;
    oid: number;
    fields: FieldDef[];
    rows: R[];
  }

  export interface PoolClient {
    query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: readonly unknown[],
    ): Promise<QueryResult<R>>;
    release(err?: Error | boolean): void;
  }

  export class Pool {
    constructor(config?: PoolConfig);
    connect(): Promise<PoolClient>;
    query<R extends QueryResultRow = QueryResultRow>(
      text: string,
      values?: readonly unknown[],
    ): Promise<QueryResult<R>>;
    end(): Promise<void>;
    on(event: 'error', listener: (err: Error, client: PoolClient) => void): this;
  }

  export const types: {
    setTypeParser(oid: number, parseFn: (val: string) => unknown): void;
  };
}

declare module 'express' {
  import type { IncomingMessage, ServerResponse } from 'node:http';

  export interface CookieOptions {
    maxAge?: number;
    expires?: Date;
    httpOnly?: boolean;
    path?: string;
    domain?: string;
    secure?: boolean;
    signed?: boolean;
    sameSite?: boolean | 'lax' | 'strict' | 'none';
  }

  export interface MulterFile {
    fieldname: string;
    originalname: string;
    encoding: string;
    mimetype: string;
    size: number;
    buffer: Buffer;
    destination?: string;
    filename?: string;
    path?: string;
  }

  export interface Request extends IncomingMessage {
    body: unknown;
    params: Record<string, string>;
    query: Record<string, string | string[] | undefined>;
    headers: Record<string, string | string[] | undefined>;
    cookies: Record<string, string | undefined>;
    signedCookies: Record<string, string | undefined>;
    file?: MulterFile;
    files?: MulterFile[] | Record<string, MulterFile[]>;
    method: string;
    path: string;
    originalUrl: string;
    ip?: string;
    protocol?: string;
    secure?: boolean;
    hostname?: string;
    user?: import('../../../shared/types.ts').UserPublic;
    get(name: string): string | undefined;
    header(name: string): string | undefined;
  }

  export interface Response extends ServerResponse {
    status(code: number): this;
    json(body?: unknown): this;
    send(body?: unknown): this;
    setHeader(name: string, value: string | number | readonly string[]): this;
    set(field: string, value: string | string[]): this;
    type(type: string): this;
    cookie(name: string, val: string, options?: CookieOptions): this;
    clearCookie(name: string, options?: CookieOptions): this;
    sendFile(path: string, callback?: (err?: Error) => void): void;
    redirect(url: string): void;
    redirect(status: number, url: string): void;
  }

  export type NextFunction = (err?: unknown) => void;

  export type RequestHandler = (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => void | Promise<void>;

  export type ErrorRequestHandler = (
    err: unknown,
    req: Request,
    res: Response,
    next: NextFunction,
  ) => void | Promise<void>;

  export interface Router {
    use(...handlers: Array<RequestHandler | ErrorRequestHandler | Router>): this;
    use(path: string, ...handlers: Array<RequestHandler | ErrorRequestHandler | Router>): this;
    get(path: string, ...handlers: RequestHandler[]): this;
    post(path: string, ...handlers: RequestHandler[]): this;
    put(path: string, ...handlers: RequestHandler[]): this;
    patch(path: string, ...handlers: RequestHandler[]): this;
    delete(path: string, ...handlers: RequestHandler[]): this;
  }

  export interface Express extends Router {
    (req: IncomingMessage, res: ServerResponse): void;
    set(setting: string, val: unknown): this;
    listen(port: number, callback?: () => void): import('node:http').Server;
    listen(port: number, hostname: string, callback?: () => void): import('node:http').Server;
  }

  export interface ServeStaticOptions {
    index?: boolean | string | string[];
    maxAge?: number | string;
    etag?: boolean;
    fallthrough?: boolean;
  }

  export function json(options?: { limit?: string | number }): RequestHandler;
  export function urlencoded(options?: { extended?: boolean }): RequestHandler;
  export function static(root: string, options?: ServeStaticOptions): RequestHandler;
  export function Router(): Router;

  interface ExpressStatic {
    (): Express;
    json(options?: { limit?: string | number }): RequestHandler;
    urlencoded(options?: { extended?: boolean }): RequestHandler;
    static(root: string, options?: ServeStaticOptions): RequestHandler;
    Router(): Router;
  }

  const express: ExpressStatic;
  export default express;
}

declare module 'cors' {
  import type { RequestHandler } from 'express';

  export interface CorsOptions {
    origin?:
      | boolean
      | string
      | RegExp
      | (string | RegExp)[]
      | ((origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void);
    methods?: string | string[];
    allowedHeaders?: string | string[];
    credentials?: boolean;
    optionsSuccessStatus?: number;
  }

  export default function cors(options?: CorsOptions): RequestHandler;
}

declare module 'helmet' {
  import type { RequestHandler } from 'express';

  export interface HelmetOptions {
    contentSecurityPolicy?:
      | boolean
      | {
          useDefaults?: boolean;
          directives?: Record<string, null | string | readonly string[]>;
        };
    crossOriginEmbedderPolicy?: boolean | { policy?: 'require-corp' | 'credentialless' | 'unsafe-none' };
    crossOriginOpenerPolicy?: boolean | { policy?: 'same-origin' | 'same-origin-allow-popups' | 'unsafe-none' };
    crossOriginResourcePolicy?: boolean | { policy?: 'same-origin' | 'same-site' | 'cross-origin' };
    frameguard?: boolean | { action?: 'deny' | 'sameorigin' };
    referrerPolicy?: boolean | { policy?: string | string[] };
    [key: string]: unknown;
  }

  export default function helmet(options?: HelmetOptions): RequestHandler;
}

declare module 'express-rate-limit' {
  import type { Request, RequestHandler } from 'express';

  export interface RateLimitOptions {
    windowMs?: number;
    limit?: number;
    max?: number;
    standardHeaders?: boolean | 'draft-6' | 'draft-7' | 'draft-8';
    legacyHeaders?: boolean;
    message?: unknown;
    statusCode?: number;
    skip?: (req: Request) => boolean | Promise<boolean>;
    keyGenerator?: (req: Request) => string | Promise<string>;
    [key: string]: unknown;
  }

  export function rateLimit(options?: RateLimitOptions): RequestHandler;
  export default rateLimit;
}

declare module 'cookie-parser' {
  import type { RequestHandler } from 'express';

  export default function cookieParser(secret?: string | string[]): RequestHandler;
}

declare module 'multer' {
  import type { Request, RequestHandler } from 'express';

  export interface FileFilterCallback {
    (error: Error): void;
    (error: null, acceptFile: boolean): void;
  }

  export interface MulterOptions {
    storage?: unknown;
    dest?: string;
    limits?: {
      fileSize?: number;
      files?: number;
    };
    fileFilter?: (
      req: Request,
      file: import('express').MulterFile,
      callback: FileFilterCallback,
    ) => void;
  }

  export interface MulterInstance {
    single(fieldName: string): RequestHandler;
    array(fieldName: string, maxCount?: number): RequestHandler;
    fields(fields: Array<{ name: string; maxCount?: number }>): RequestHandler;
    none(): RequestHandler;
    any(): RequestHandler;
  }

  interface MulterFactory {
    (options?: MulterOptions): MulterInstance;
    memoryStorage(): unknown;
    diskStorage(options: unknown): unknown;
  }

  const multer: MulterFactory;
  export default multer;
}

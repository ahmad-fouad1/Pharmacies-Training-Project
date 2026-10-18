import type { NextFunction, Request, RequestHandler, Response } from "express";

/**
 * Express 5 route signatures accept one handler per slot, not handler arrays,
 * so guards that must run together are composed into a single middleware here.
 */
export function sequence(...middlewares: RequestHandler[]): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const run = (index: number) => {
      if (index >= middlewares.length) {
        return next();
      }

      middlewares[index](req, res, (error?: unknown) => {
        if (error) {
          return next(error);
        }
        run(index + 1);
      });
    };

    run(0);
  };
}

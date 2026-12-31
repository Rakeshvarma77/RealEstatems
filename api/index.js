let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = import('../dist-server/server/src/app.js')
      .then((mod) => mod.createApp())
      .catch((err) => {
        appPromise = null;
        throw err;
      });
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    console.error('DirectEstate API initialization failed:', err);
    const message =
      err instanceof Error ? err.message : 'Server initialization failed.';
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(
        JSON.stringify({
          error: 'API initialization failed.',
          detail: message,
        }),
      );
    }
  }
}

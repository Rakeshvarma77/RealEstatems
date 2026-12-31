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
    await new Promise((resolve, reject) => {
      const done = () => {
        res.off('finish', done);
        res.off('close', done);
        res.off('error', onError);
        resolve();
      };
      const onError = (err) => {
        res.off('finish', done);
        res.off('close', done);
        res.off('error', onError);
        reject(err);
      };
      res.once('finish', done);
      res.once('close', done);
      res.once('error', onError);
      app(req, res);
    });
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

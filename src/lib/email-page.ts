/** The small page shown when someone follows a link in an email. `body` must already be safe HTML. */
export const emailPage = (body: string, status = 200) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>GrowthHub</title><body style="font-family:sans-serif;max-width:28rem;margin:4rem auto;padding:0 1rem">${body}`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "no-referrer" } }
  );

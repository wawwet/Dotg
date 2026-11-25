/** Authenticated transport only: Framer remains the single capability authority. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { browserDocumentSource } from "../../../src/codraw/output.js";

/** A real standalone browser document, never an app-origin eval or a server render.
 * The HTTP sandbox (not an HTML meta tag) makes the document origin opaque.
 * Its source can still navigate itself; it is not a general network/OS sandbox.
 */
export const FRAMER_DOCUMENT_HEADERS = Object.freeze({
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()",
  "content-security-policy": [
    "sandbox allow-scripts", "default-src 'none'", "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'", "img-src data: blob:", "font-src data:",
    "media-src data: blob:", "connect-src 'none'", "worker-src 'none'",
    "object-src 'none'", "frame-src 'none'", "base-uri 'none'",
    "form-action 'none'", "frame-ancestors 'none'",
  ].join("; "),
});

export function framerDocumentUrl(botId:string,conversationId:string,frameUnitId:string,sourceRevision:string) {
  return "/amb/api/framer/document?"+new URLSearchParams({botId,conversationId,frameUnitId,sourceRevision}).toString();
}

/** Reuse the existing optional READY/renderFrame hook. No app bridge, no status
 * attestation and no changes to the stored scene. Ordinary HTML draws normally.
 */
export function framerDocumentHtml(source:string) {
  const boot="<script>window.addEventListener('load',async()=>{if(window.READY!==undefined)await window.READY;if(typeof window.renderFrame==='function')await window.renderFrame(0);},{once:true});</script>";
  const doctype=/^\uFEFF?\s*<!doctype html\s*>/i.exec(source);
  return doctype ? source.slice(0,doctype[0].length)+boot+source.slice(doctype[0].length) : "<!doctype html>"+boot+source;
}

export function framerRoutes({ app }: WebContext): Route {
  return async (req, res, url, _seg, p, method) => {
    if (p === "/framer/capabilities" && method === "GET")
      return send(res, 200, app.framer.discover(url.searchParams.get("group") ?? undefined));
    if (p === "/framer/document" && method === "GET") {
      const keys=["botId","conversationId","frameUnitId","sourceRevision"];
      if([...url.searchParams.keys()].some(key=>!keys.includes(key)) ||
        keys.some(key=>url.searchParams.getAll(key).length!==1 || !url.searchParams.get(key)))
        throw new HttpError(400,"Invalid Framer document request");
      const botId=url.searchParams.get("botId")!,conversationId=url.searchParams.get("conversationId")!;
      const frameUnitId=url.searchParams.get("frameUnitId")!,sourceRevision=url.searchParams.get("sourceRevision")!;
      if(app.store.getConversation(conversationId)?.botId!==botId)
        throw new HttpError(403,"Framer: unauthorized conversation");
      let result:unknown;
      try {
        result=await app.agent.framerInvoke(botId,conversationId,{operation:"preview",frameUnitId,sourceRevision});
      } catch(error) { throw new HttpError(400,(error as Error).message); }
      const identity=result as {frameUnitId?:unknown;sourceRevision?:unknown}|null;
      const source=browserDocumentSource(result);
      if(!identity || identity.frameUnitId!==frameUnitId || identity.sourceRevision!==sourceRevision || source===undefined)
        throw new HttpError(409,"Framer: standalone preview currently requires a self-contained still without parameters or external resources");
      res.writeHead(200,FRAMER_DOCUMENT_HEADERS);
      res.end(framerDocumentHtml(source));
      return;
    }
    if (p !== "/framer" || method !== "POST") return false;
    const body = await readJson(req);
    if (!body || typeof body.botId !== "string" || typeof body.conversationId !== "string" ||
        Object.keys(body).some(key => !["botId", "conversationId", "request"].includes(key)))
      throw new HttpError(400, "Invalid Framer request");
    if (app.store.getConversation(body.conversationId)?.botId !== body.botId)
      throw new HttpError(403, "Framer: unauthorized conversation");
    try {
      const result=await app.agent.framerInvoke(body.botId,body.conversationId,body.request);
      // Only the web transport attaches a document URL. Every navigation
      // rechecks the session and exact revision; no new grant/cache is needed.
      if(body.request?.operation==="preview" && browserDocumentSource(result)!==undefined) {
        return send(res,200,{result,browserUrl:framerDocumentUrl(body.botId,body.conversationId,
          body.request.frameUnitId,body.request.sourceRevision)});
      }
      return send(res,200,{result});
    } catch (error) { throw new HttpError(400, (error as Error).message); }
  };
}

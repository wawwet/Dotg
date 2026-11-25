/** Authenticated transport only: Framer remains the single capability authority. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { browserDocumentSource, browserAssetFile } from "../../../src/codraw/output.js";

import type { FilePreviews } from "../file-previews.js";
export { FRAMER_DOCUMENT_HEADERS, framerDocumentHtml } from "../file-previews.js";

export function framerDocumentUrl(botId:string,conversationId:string,frameUnitId:string,sourceRevision:string) {
  return "/amb/api/framer/document?"+new URLSearchParams({botId,conversationId,frameUnitId,sourceRevision}).toString();
}

export function framerRoutes({ app }: WebContext, filePreviews:FilePreviews): Route {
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
      const load=async()=>{
        const result=await app.agent.framerInvoke(botId,conversationId,{operation:"preview",frameUnitId,sourceRevision});
        const identity=result as {frameUnitId?:unknown;sourceRevision?:unknown}|null;
        if(!identity || identity.frameUnitId!==frameUnitId || identity.sourceRevision!==sourceRevision)
          throw new Error("Framer: revision mismatch");
        return result;
      };
      let result:unknown;
      try { result=await load(); }
      catch(error) { throw new HttpError(400,(error as Error).message); }
      const location=(result as {documentAvailable?:boolean}).documentAvailable===true
        ? filePreviews.sceneGrant(result,load,id=>browserAssetFile(app,botId,conversationId,id)) : undefined;
      if(!location) throw new HttpError(409,"Framer: standalone preview requires a committed still with supported text members and explicit pinned CDN scripts; parameters and unsupported media types are not yet supported");
      res.writeHead(303,{"location":location,"cache-control":"no-store","referrer-policy":"no-referrer"});
      res.end();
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
      if(body.request?.operation==="preview" && body.request.parameterValues===undefined && (result as {documentAvailable?:boolean}).documentAvailable===true && browserDocumentSource(result)!==undefined) {
        return send(res,200,{result,browserUrl:framerDocumentUrl(body.botId,body.conversationId,
          body.request.frameUnitId,body.request.sourceRevision)});
      }
      return send(res,200,{result});
    } catch (error) { throw new HttpError(400, (error as Error).message); }
  };
}

/** Authenticated transport only: Framer remains the single capability authority. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { browserDocumentSource, browserAssetFile } from "../../../src/codraw/output.js";

import type { FilePreviews } from "../file-previews.js";
export { FRAMER_DOCUMENT_HEADERS, framerDocumentHtml } from "../file-previews.js";

export function framerDocumentUrl(botId:string,conversationId:string,frameUnitId:string,sourceRevision:string,frame=0) {
  const params=new URLSearchParams({botId,conversationId,frameUnitId,sourceRevision});
  if(frame!==0)params.set("frame",String(frame));
  return "/amb/api/framer/document?"+params.toString();
}

export function framerRoutes({ app }: WebContext, filePreviews:FilePreviews): Route {
  return async (req, res, url, _seg, p, method) => {
    if (p === "/framer/capabilities" && method === "GET")
      return send(res, 200, app.framer.discover(url.searchParams.get("group") ?? undefined));
    if (p === "/framer/document" && method === "GET") {
      const keys=["botId","conversationId","frameUnitId","sourceRevision"];
      const frameValue=url.searchParams.get("frame");
      if([...url.searchParams.keys()].some(key=>!keys.includes(key)&&key!=="frame") ||
        keys.some(key=>url.searchParams.getAll(key).length!==1 || !url.searchParams.get(key)) ||
        url.searchParams.getAll("frame").length>1 ||
        (frameValue!==null && !/^(0|[1-9][0-9]{0,4})$/.test(frameValue)))
        throw new HttpError(400,"Invalid Framer document request");
      const botId=url.searchParams.get("botId")!,conversationId=url.searchParams.get("conversationId")!;
      const frameUnitId=url.searchParams.get("frameUnitId")!,sourceRevision=url.searchParams.get("sourceRevision")!;
      const frame=Number(frameValue??0);
      if(app.store.getConversation(conversationId)?.botId!==botId)
        throw new HttpError(403,"Framer: unauthorized conversation");
      const load=async()=>{
        const result=await app.agent.framerInvoke(botId,conversationId,{operation:"preview",frameUnitId,sourceRevision,frame});
        const identity=result as {frameUnitId?:unknown;sourceRevision?:unknown;frame?:unknown}|null;
        if(!identity || identity.frameUnitId!==frameUnitId || identity.sourceRevision!==sourceRevision || identity.frame!==frame)
          throw new Error("Framer: revision mismatch");
        return result;
      };
      let result:unknown;
      try { result=await load(); }
      catch(error) { throw new HttpError(400,(error as Error).message); }
      const location=(result as {documentAvailable?:boolean}).documentAvailable===true
        ? filePreviews.sceneGrant(result,load,id=>browserAssetFile(app,botId,conversationId,id)) : undefined;
      if(!location) throw new HttpError(409,"Framer: standalone preview requires supported source members, media, dependencies and frame inputs");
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
      // Committed inputs use the stable authorized document route. Transient
      // overrides live only in the existing expiring preview grant, not a URL
      // query, stored revision or separate state manager.
      if(body.request?.operation==="preview" && (result as {documentAvailable?:boolean}).documentAvailable===true && browserDocumentSource(result)!==undefined) {
        const {botId,conversationId}=body;
        if(body.request.parameterValues===undefined)
          return send(res,200,{result,browserUrl:framerDocumentUrl(botId,conversationId,
            body.request.frameUnitId,body.request.sourceRevision,body.request.frame??0)});
        const request=structuredClone(body.request);
        const expected=(result as {parameterState?:{digest?:string}}).parameterState?.digest;
        if(!expected) throw new Error("Framer: transient parameters unavailable");
        const load=async()=>{
          const next=await app.agent.framerInvoke(botId,conversationId,request);
          const state=next as {frameUnitId?:string;sourceRevision?:string;frame?:number;parameterState?:{digest?:string;mode?:string}};
          if(state.frameUnitId!==request.frameUnitId || state.sourceRevision!==request.sourceRevision ||
            state.frame!==(request.frame??0) || state.parameterState?.digest!==expected || state.parameterState?.mode!=="transient")
            throw new Error("Framer: transient preview changed");
          return next;
        };
        const browserUrl=filePreviews.sceneGrant(result,load,id=>browserAssetFile(app,botId,conversationId,id));
        if(!browserUrl) throw new Error("Framer: preview unavailable");
        return send(res,200,{result,browserUrl});
      }
      return send(res,200,{result});
    } catch (error) { throw new HttpError(400, (error as Error).message); }
  };
}

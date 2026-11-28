/** Authenticated transport only: Framer remains the single capability authority. */
import { HttpError, readJson, send, type Route, type WebContext } from "../http.js";
import { browserDocumentSource, browserAssetFile, validateCapturedPng, validateCapturedWebm, browserVideoExportAvailable } from "../../../src/codraw/core/output.js";

import { type FilePreviews, MAX_SCENE_EXPORT_BYTES, MAX_SCENE_VIDEO_BYTES } from "../file-previews.js";
import { saveLibraryUpload } from "./library.js";
import { FRAMER_SERVICE_CAPABILITIES } from "../../../src/tools/framer/index.js";
export { FRAMER_DOCUMENT_HEADERS, framerDocumentHtml } from "../file-previews.js";

export function framerDocumentUrl(botId:string,conversationId:string,frameUnitId:string,sourceRevision:string,frame=0) {
  const params=new URLSearchParams({botId,conversationId,frameUnitId,sourceRevision});
  if(frame!==0)params.set("frame",String(frame));
  return "/amb/api/framer/document?"+params.toString();
}

export function framerRoutes({ app }: WebContext, filePreviews:FilePreviews): Route {
  return async (req, res, url, _seg, p, method) => {
    if (p === "/framer/capabilities" && method === "GET")
      return send(res, 200, {
        ...app.framer.discover(url.searchParams.get("group") ?? undefined),
        service: FRAMER_SERVICE_CAPABILITIES
      });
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
    const exporting=p==="/framer/export";
    if ((p !== "/framer" && !exporting) || method !== "POST") return false;
    const body = await readJson(req);
    if (!body || typeof body.botId !== "string" || typeof body.conversationId !== "string" ||
        Object.keys(body).some(key => !["botId", "conversationId", "request",...(exporting?["format"]:[])].includes(key)))
      throw new HttpError(400, "Invalid Framer request");
    if (app.store.getConversation(body.conversationId)?.botId !== body.botId)
      throw new HttpError(403, "Framer: unauthorized conversation");
    try {
      if(exporting){
        // Explicit authenticated admission, never a capability exposed to the agent.
        // Export only committed inputs: current publish has no transient digest.
        const {botId,conversationId}=body;
        const format=body.format??"png";
        if(format!=="png"&&format!=="webm")throw Error("Framer: unsupported export format");
        const request=body.request;
        if(!request||request.operation!=="preview"||
          Object.keys(request).some(key=>!["operation","frameUnitId","sourceRevision","frame"].includes(key)))
          throw Error("Framer: export requires a committed preview request");
        const target=structuredClone(request);
        const scope=app.session.current(botId,conversationId).id;
        const frame=target.frame??0;
        const load=async()=>{
          if(app.session.current(botId,conversationId).id!==scope)throw Error("Framer: export session changed");
          const result=await app.agent.framerInvoke(botId,conversationId,target);
          const state=result as {frameUnitId?:string;sourceRevision?:string;frame?:number;documentAvailable?:boolean};
          if(state.frameUnitId!==target.frameUnitId||state.sourceRevision!==target.sourceRevision||
            state.frame!==frame||state.documentAvailable!==true||!browserDocumentSource(result))
            throw Error("Framer: export preview unavailable");
          return result;
        };
        const result=await load();
        const scene=result as {timeline?:unknown;width?:unknown;height?:unknown};
        if(format==="webm"&&!browserVideoExportAvailable(scene.timeline,frame,scene.width,scene.height))
          throw Error("Framer: video requires a timeline from frame zero, at most 60 seconds and 60 fps, within the pixel budget");
        const maxBytes=format==="webm"?MAX_SCENE_VIDEO_BYTES:MAX_SCENE_EXPORT_BYTES;
        const browserUrl=filePreviews.sceneGrant(result,load,id=>browserAssetFile(app,botId,conversationId,id),
          async(bytes,input)=>{
            const state=input as {width:number;height:number};
            (format==="webm"?validateCapturedWebm:validateCapturedPng)(bytes,state.width,state.height);
            // Reuse the existing Library upload, Session link and publish contract.
            const item=await saveLibraryUpload(app,botId,"codraw-"+target.sourceRevision.slice(0,12)+"-"+frame+"."+format,
              [bytes],maxBytes);
            await load();
            app.session.attach(botId,conversationId,{unitId:item.unitId,label:item.name});
            await app.agent.framerInvoke(botId,conversationId,{operation:"publish",frameUnitId:target.frameUnitId,
              sourceRevision:target.sourceRevision,frame,outputUnitId:item.unitId,format});
            return {unitId:item.unitId,assetId:item.id,sourceRevision:target.sourceRevision,frame,format,provenance:"client-reported"};
          },format);
        if(!browserUrl)throw Error("Framer: export unavailable");
        return send(res,200,{browserUrl,format,sourceRevision:target.sourceRevision,frame});
      }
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

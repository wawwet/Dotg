/** Extend the original cards with a view of an existing Library file. */
import {sourcePresentation} from '../../board/cards.js';
import type {BoardPresentation,BoardNode} from '../../board/board.js';
import type {GraphProjection,GraphResource} from '../core/graph-query.js';
const MEDIA_H=160;
export function mediaPresentation(graph:()=>GraphProjection):BoardPresentation {
  const preview=(node:BoardNode):GraphResource['preview']=>node.type==='connector'?undefined:graph().nodes.find(n=>'n:'+n.id===node.id)?.resource?.preview;
  return {
    ...sourcePresentation,
    measure(node,degree){const size=sourcePresentation.measure(node,degree);return preview(node)?{width:size.width,height:size.height+MEDIA_H}:size;},
    render(node,placement,delay){
      const card=sourcePresentation.render(node,placement,delay),file=preview(node);
      if(!file)return card;
      const host=card.querySelector('.card');if(!host)return card;
      const box=document.createElement('div');box.className='workflow-media-preview';
      const url='/amb/api/library/'+encodeURIComponent(file.assetId)+'/file';
      if(file.kind==='image'){const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.alt=node.label;img.src=url;box.append(img);}
      else {const media=document.createElement(file.kind);media.preload='metadata';media.controls=true;media.dataset.boardControl='';media.src=url;box.append(media);}
      const desc=host.querySelector('.desc'),head=host.querySelector('.head');
      if(desc)desc.before(box);else if(head)head.after(box);else host.prepend(box);
      return card;
    }
  };
}

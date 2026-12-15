import {createHash} from "node:crypto";

// Authenticated callers supply the source bytes. Only converted JPEGs are
// retained here, never originals, download URLs, user IDs or permissions.
const previews=new Map(),converting=new Map();
const budget=8*1024*1024;
let used=0;
function remove(key){
  const row=previews.get(key);
  if(!row)return;
  clearTimeout(row.timer);
  used-=row.image.length;
  previews.delete(key);
}

export async function heicPreview(buffer){
  const hash=createHash("sha256").update(buffer).digest("hex");
  const cached=previews.get(hash);
  if(cached&&cached.until>Date.now())return cached.image;
  remove(hash);
  if(!converting.has(hash)){
    const job=encode(buffer).then(image=>{
      if(image.length<=budget){
        while(used+image.length>budget||previews.size>=48)remove(previews.keys().next().value);
        const timer=setTimeout(()=>remove(hash),60000);
        timer.unref?.();
        previews.set(hash,{image,until:Date.now()+60000,timer});
        used+=image.length;
      }
      return image;
    }).finally(()=>converting.delete(hash));
    converting.set(hash,job);
  }
  return converting.get(hash);
}

async function encode(buffer){
     const {default:decode}=await import("heic-decode");
     const {default:jpeg}=await import("jpeg-js");
     const frames=await decode.all({buffer});
     try{
       const frame=frames[0];
       if(!frame?.width||!frame.height||frame.width*frame.height>64000000)throw Error("HEIC_SIZE");
       const raw=await frame.decode();
       const scale=Math.min(1,1920/Math.max(raw.width,raw.height));
       const width=Math.max(1,Math.round(raw.width*scale)),height=Math.max(1,Math.round(raw.height*scale));
       const data=Buffer.alloc(width*height*4);
       const dest=new Uint32Array(data.buffer,data.byteOffset,width*height);
       const pixels=new Uint32Array(raw.data.buffer,raw.data.byteOffset,raw.width*raw.height);
       for(let y=0;y<height;y++){
         const offset=Math.floor(y*raw.height/height)*raw.width;
         for(let x=0;x<width;x++)dest[y*width+x]=pixels[offset+Math.floor(x*raw.width/width)];
       }
       const image=jpeg.encode({data,width,height},85).data;

       return image;
     }finally{frames.dispose()}
}

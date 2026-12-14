export async function heicPreview(buffer){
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

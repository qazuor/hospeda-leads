// Spec 114 §6.3: 64-bit difference hash (dHash) of an image. Shared by the CRM and the user script, so it must stay free of
// server-only imports. The pure part (luminance grid → hash) runs anywhere; the canvas part only in a browser.

/** Grid size: 9 columns × 8 rows gives 8 left/right comparisons per row, 64 bits in total. */
export const DHASH_COLUMNS=9,DHASH_ROWS=8;
/** A dHash: 64 bits as 16 lowercase hex characters. */
export const DHASH_PATTERN=/^[0-9a-f]{16}$/;

/**
 * The dHash of a 9×8 luminance grid (8 rows of 9 values). Rows are read top to bottom and, inside a row, each pixel is compared
 * with the one to its right: the bit is 1 when the left pixel is brighter. Bits are packed most significant first.
 * Throws when the grid is not 8 rows of 9 finite numbers.
 */
export function dhashFromLuminance({luminance}:{readonly luminance:readonly (readonly number[])[]}):{readonly hash:string}{
 if(luminance.length!==DHASH_ROWS||luminance.some(row=>row.length!==DHASH_COLUMNS||row.some(v=>!Number.isFinite(v))))throw new Error(`dHash needs ${DHASH_ROWS} rows of ${DHASH_COLUMNS} finite luminance values.`);
 let hash='',nibble=0,bits=0;
 for(const row of luminance)for(let c=0;c<DHASH_COLUMNS-1;c++){
  nibble=(nibble<<1)|(row[c]!>row[c+1]!?1:0);
  if(++bits===4){hash+=nibble.toString(16);nibble=0;bits=0;}
 }
 return {hash};
}

/** Number of differing bits between two dHashes (0–64). Throws when either value is not a 16-hex-character dHash. */
export function hammingDistance({a,b}:{readonly a:string;readonly b:string}):number{
 if(!DHASH_PATTERN.test(a)||!DHASH_PATTERN.test(b))throw new Error('hammingDistance needs two 16-character lowercase hex dHashes.');
 let distance=0;
 for(let i=0;i<16;i++){let x=Number.parseInt(a[i]!,16)^Number.parseInt(b[i]!,16);while(x){distance+=x&1;x>>=1;}}
 return distance;
}

/** ITU-R BT.601 luma, the weights of spec 114 §6.3. */
export const luminanceOf=({r,g,b}:{readonly r:number;readonly g:number;readonly b:number}):number=>0.299*r+0.587*g+0.114*b;

/**
 * Browser only: draws an image on a 9×8 canvas and returns its luminance grid. Null when the image cannot be read (not loaded,
 * zero size, or a cross-origin image that taints the canvas); callers then skip the hash instead of guessing.
 */
export function luminanceGridFromImage({image,doc=document}:{readonly image:CanvasImageSource;readonly doc?:Document}):{readonly luminance:number[][]}|null{
 try{
  const canvas=doc.createElement('canvas');canvas.width=DHASH_COLUMNS;canvas.height=DHASH_ROWS;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)return null;
  ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,0,0,DHASH_COLUMNS,DHASH_ROWS);
  const data=ctx.getImageData(0,0,DHASH_COLUMNS,DHASH_ROWS).data,luminance:number[][]=[];
  for(let y=0;y<DHASH_ROWS;y++){const row:number[]=[];for(let x=0;x<DHASH_COLUMNS;x++){const i=(y*DHASH_COLUMNS+x)*4;row.push(luminanceOf({r:data[i]!,g:data[i+1]!,b:data[i+2]!}));}luminance.push(row);}
  return {luminance};
 }catch{return null;}
}

/** Browser only: the dHash of an image, or null when it cannot be read on a canvas. */
export function dhashFromImage({image,doc}:{readonly image:CanvasImageSource;readonly doc?:Document}):{readonly hash:string}|null{
 const grid=luminanceGridFromImage({image,doc});
 return grid?dhashFromLuminance({luminance:grid.luminance}):null;
}

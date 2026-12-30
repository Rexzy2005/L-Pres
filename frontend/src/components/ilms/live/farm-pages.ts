// Farm endpoints use stable ordering and a maximum page size of 200.
// Never present partial choices after an error or a shifting page boundary.
export async function farmPages<T extends {id:string}>(
  path:string, read:(url:string)=>Promise<T[]>, cancelled=()=>false,
):Promise<T[]> {
  const rows:T[]=[];
  const seen=new Set<string>();
  const separator=path.includes("?")?"&":"?";
  const limit=200;
  while(!cancelled()) {
    const page=await read(`${path}${separator}limit=${limit}&offset=${rows.length}`);
    for(const item of page){
      if(seen.has(item.id)) throw new Error("The list changed while loading. Refresh and try again.");
      seen.add(item.id);
      rows.push(item);
    }
    if(page.length<limit) return rows;
  }
  throw new Error("Loading cancelled.");
}

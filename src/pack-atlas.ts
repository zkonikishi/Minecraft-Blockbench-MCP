// Only whole, single-texture Generic cube repacks can change the texture's
// UV space without invalidating unrelated artwork (e.g. a mesh or decal).
type Atlas = {uuid:string; width:number; height:number; uv_width:number; uv_height:number};
type Node = {uuid:string};
export function repackAtlas(id:string|undefined, selected:Set<string>, resize:boolean,
    host:any=globalThis):Atlas|undefined {
  const project=host.Project, textures=host.Texture?.all, elements:Node[]=project?.elements;
  if (!resize || !id || project?.format?.id !== 'free' || textures?.length !== 1 ||
      !elements?.length || elements.length !== selected.size || elements.some(e=>!selected.has(e.uuid))) return;
  const texture:Atlas=textures[0];
  if (texture.uuid===id && Number.isSafeInteger(texture.width) && texture.width>0 &&
      Number.isSafeInteger(texture.height) && texture.height>0) return texture;
}

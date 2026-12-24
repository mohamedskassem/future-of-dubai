import mapboxgl from 'mapbox-gl';

/**
 * Mapbox GL JS does its heavy work in background workers, which it starts as modules from a blob address.
 * Chrome refuses those on a page opened from disk, and then the style opens but nothing is ever drawn.
 * The same worker under a data address is allowed. A page on a web address needs none of this.
 */
export async function allowFromDisk() {
  if (location.protocol !== 'file:' || !mapboxgl.workerUrl.startsWith('blob:')) return;
  mapboxgl.workerUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(await (await fetch(mapboxgl.workerUrl)).text())}`;
}

/** Calls back once a map has received something to draw. */
export const onFirstTile = (map: mapboxgl.Map, then: () => void) => {
  const look = (e: { tile?: unknown; sourceDataType?: string }) => {
    if (!e.tile || e.sourceDataType === 'error') return;
    map.off('sourcedata', look as never);
    then();
  };
  map.on('sourcedata', look as never);
};

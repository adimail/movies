/**
 * The source list links posters at whatever size they were found, up to 4050x6000. Most of them
 * sit on CDNs that can resize on the fly, so ask for the size that is actually going to be shown.
 */
const TMDB = /^https:\/\/(?:media\.themoviedb\.org|image\.tmdb\.org)\/t\/p\/[^/]+\/([^/?]+)$/;
const AMAZON = /^(https:\/\/m\.media-amazon\.com\/images\/([A-Z])\/[^.]+)\.(?:.*\.)?(jpe?g|png|webp)$/i;
const WIKIMEDIA = /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/(\w)\/(\w\w)\/([^/]+)$/;

const TMDB_WIDTHS = [185, 342, 500, 780];

export function posterUrl(url: string, width: number): string {
  const tmdb = TMDB.exec(url);
  if (tmdb) {
    const size = TMDB_WIDTHS.find((w) => w >= width) ?? 780;
    return `https://image.tmdb.org/t/p/w${size}/${tmdb[1]}`;
  }

  const amazon = AMAZON.exec(url);
  if (amazon) {
    const [, base, bucket, extension] = amazon;
    return bucket === "M"
      ? `${base}._V1_QL80_UX${width}_.${extension}`
      : `${base}._AC_UF${width},${Math.round(width * 1.5)}_QL80_.${extension}`;
  }

  const wikimedia = WIKIMEDIA.exec(url);
  if (wikimedia) {
    const [, a, ab, file] = wikimedia;
    return `https://upload.wikimedia.org/wikipedia/commons/thumb/${a}/${ab}/${file}/${width <= 330 ? 330 : 500}px-${file}`;
  }

  return url;
}

const canResize = (url: string) => TMDB.test(url) || AMAZON.test(url);

export function posterSrcSet(url: string): string | undefined {
  if (!canResize(url)) return undefined;
  return TMDB_WIDTHS.map((width) => `${posterUrl(url, width)} ${width}w`).join(", ");
}

/** Width used for 3D textures and as the instantly available preview everywhere else. */
export const TEXTURE_WIDTH = 342;

/** Piezas compartidas del brand kit: miniatura de logo e importación al kit. */
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { ensureImage, getImage, importImageFile } from "../core/images";
import { getSettings, useSettings } from "../settings";

export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "gif", "bmp"];

/** URL (blob del mismo origen) de un asset, cuando termina de cargar. */
export function useAssetUrl(asset: string): string | null {
  const [url, setUrl] = useState<string | null>(() => getImage(asset)?.src ?? null);
  useEffect(() => {
    let alive = true;
    ensureImage(asset).then((img) => alive && setUrl(img?.src ?? null));
    return () => {
      alive = false;
    };
  }, [asset]);
  return url;
}

export function LogoThumb({ asset, size = 44 }: { asset: string; size?: number }) {
  const url = useAssetUrl(asset);
  return (
    <span className="logo-thumb" style={{ width: size, height: size }}>
      {url ? <img src={url} alt="" /> : <i>…</i>}
    </span>
  );
}

/** Elige una imagen del disco, la importa y la añade al brand kit. Devuelve el asset y su tamaño. */
export async function pickAndImportLogo(filterName: string) {
  const path = await open({ multiple: false, filters: [{ name: filterName, extensions: IMAGE_EXTENSIONS }] });
  if (typeof path !== "string") return null;
  const res = await importImageFile(path);
  const name = path.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const { logos } = getSettings().brand;
  if (!logos.some((l) => l.asset === res.asset)) {
    useSettings.getState().update("brand", { logos: [...logos, { asset: res.asset, name }] });
  }
  return res;
}

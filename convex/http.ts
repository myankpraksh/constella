import { httpRouter } from "convex/server";

import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "'": "&#39;",
      '"': "&quot;",
    };
    return entities[character];
  });
}

const constellaMark = `<svg class="brand-mark" viewBox="0 0 128 128" aria-hidden="true">
  <g fill="none" stroke-linecap="round" stroke-width="3.2">
    <path d="M45 17A50 50 0 0 0 17 51" stroke="#B8A7FF"/>
    <path d="M78 18A50 50 0 0 1 111 58" stroke="#2563FF"/>
    <path d="M111 84A50 50 0 0 1 59 112" stroke="#2563FF"/>
    <path d="M34 105A50 50 0 0 1 17 77" stroke="#B8A7FF"/>
    <path d="M61 30L49 65 38 97M29 64L96 73" stroke="#F7F8FA"/>
  </g>
  <circle cx="64" cy="16" r="10" fill="#F7F8FA" stroke="#0B132B" stroke-width="3"/>
  <circle cx="16" cy="64" r="9" fill="#B8A7FF" stroke="#0B132B" stroke-width="3"/>
  <circle cx="110" cy="72" r="9" fill="#2563FF" stroke="#0B132B" stroke-width="3"/>
  <circle cx="46" cy="110" r="9" fill="#B8A7FF" stroke="#0B132B" stroke-width="3"/>
</svg>`;

const showReel = httpAction(async (ctx, request) => {
  const url = new URL(request.url);
  const isApi = url.pathname.startsWith("/api/reels/");
  const prefix = isApi ? "/api/reels/" : "/reels/";
  const slug = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\/$/, "");
  if (!slug || slug.includes("/")) {
    return new Response("Not found", { status: 404 });
  }

  const result = await ctx.runQuery(internal.publications.getPublicBySlug, { slug });
  if (!result) return new Response("Not found", { status: 404 });

  const storageUrl = result.asset.storageId
    ? await ctx.storage.getUrl(result.asset.storageId)
    : null;
  const mediaUrl = storageUrl ?? result.asset.externalUrl ?? null;
  const payload = {
    slug: result.publication.publicSlug,
    title: result.publication.title,
    caption: result.publication.caption,
    artifactVersion: result.publication.artifactVersion,
    publishedAt: result.publication.publishedAt,
    mediaUrl,
  };
  const wantsJson =
    isApi ||
    url.searchParams.get("format") === "json" ||
    request.headers.get("accept")?.includes("application/json");
  if (wantsJson) {
    return Response.json(payload, {
      headers: { "cache-control": "public, max-age=60" },
    });
  }

  const media = mediaUrl
    ? `<video controls playsinline preload="metadata" src="${escapeHtml(mediaUrl)}"></video>`
    : '<div class="media-missing">Media is currently unavailable.</div>';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0B132B"><title>${escapeHtml(payload.title)} · Constella</title>
<style>:root{color-scheme:dark;--navy:#0B132B;--indigo:#3B38C1;--blue:#2563FF;--lavender:#B8A7FF;--gray:#7B8494;--offwhite:#F7F8FA}*{box-sizing:border-box}body{margin:0;min-height:100vh;background:var(--navy);color:var(--offwhite);font:16px Inter,ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}body:before,body:after{position:fixed;z-index:0;border:1px solid rgba(37,99,255,.28);border-radius:50%;content:"";pointer-events:none}body:before{width:520px;height:520px;right:-310px;top:-190px}body:after{width:420px;height:420px;left:-280px;bottom:-190px;border-color:rgba(184,167,255,.2)}.shell{position:relative;z-index:1;width:min(100% - 32px,860px);margin:auto;padding:38px 0 64px}.brand{display:flex;align-items:center;gap:14px;margin:0 4px 28px}.brand-mark{width:58px;height:58px;flex:0 0 auto}.wordmark{font-size:30px;font-weight:500;line-height:1;letter-spacing:-.035em}.tagline{margin-top:6px;color:var(--lavender);font-size:13px;letter-spacing:.025em}.card{overflow:hidden;border:1px solid rgba(123,132,148,.28);border-radius:28px;background:var(--offwhite);color:var(--navy);box-shadow:0 28px 80px rgba(0,0,0,.28)}.content{padding:28px 32px 32px}.eyebrow{margin-bottom:14px;color:var(--indigo);font-size:12px;font-weight:800;letter-spacing:.16em;text-transform:uppercase}video{display:block;width:100%;max-height:72vh;background:#000;object-fit:contain}.media-missing{display:grid;min-height:300px;place-items:center;background:linear-gradient(135deg,var(--indigo),var(--navy));color:var(--offwhite)}h1{margin:0;font-size:clamp(2rem,6vw,3.6rem);font-weight:500;line-height:1.02;letter-spacing:-.045em}p{margin:20px 0 0;color:#404A5D;font-size:1.05rem;line-height:1.65}.approval{display:flex;align-items:center;gap:9px;margin-top:26px;color:var(--gray);font-size:13px}.approval-dot{width:9px;height:9px;border-radius:50%;background:var(--blue);box-shadow:0 0 0 5px rgba(37,99,255,.12)}@media(max-width:560px){.shell{width:min(100% - 20px,860px);padding-top:22px}.brand{margin-left:8px}.content{padding:24px 22px 26px}.card{border-radius:22px}}</style></head>
<body><main class="shell"><header class="brand">${constellaMark}<div><div class="wordmark">Constella</div><div class="tagline">One assistant. A constellation of agents.</div></div></header><article class="card">${media}<div class="content"><div class="eyebrow">Approved build journal</div><h1>${escapeHtml(payload.title)}</h1><p>${escapeHtml(payload.caption)}</p><div class="approval"><span class="approval-dot"></span>Human-approved · preserved in Constella</div></div></article></main></body></html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=60",
    },
  });
});

const http = httpRouter();
http.route({ pathPrefix: "/reels/", method: "GET", handler: showReel });
http.route({ pathPrefix: "/api/reels/", method: "GET", handler: showReel });

export default http;

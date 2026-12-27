// Vercel preview and local development never write to the live world Worker.
export const isCharacterPreview=()=>process.env.VERCEL_ENV!=="production"||process.env.NODE_ENV==="development";

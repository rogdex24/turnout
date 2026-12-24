import { Skia } from "@shopify/react-native-skia";

const make = (source: string) => {
  const effect = Skia.RuntimeEffect.Make(source);
  if (effect === null) throw new Error("a shader did not compile");
  return effect;
};

/**
 * One soft light over a dark ground, slowly folding on itself. `origin` is where it comes from (0 to 1 of the box), `level` how far it
 * reaches. Sines instead of noise, so a mid-range phone draws it easily, and a grain of one step hides the banding a dark gradient has.
 */
export const AURORA = make(`
uniform float2 size; uniform float t; uniform float level; uniform float2 origin;
uniform float3 hot; uniform float3 mid; uniform float3 deep; uniform float3 ground;
half4 main(float2 p) {
  float2 uv = p / size;
  float2 q = float2(uv.x - origin.x, (uv.y - origin.y) * size.y / size.x);
  q += 0.12 * float2(sin(q.y * 3.1 + t * 0.45), cos(q.x * 2.7 - t * 0.36));
  q += 0.07 * float2(sin(q.y * 6.3 - t * 0.31 + 1.7), cos(q.x * 5.1 + t * 0.4 + 0.6));
  float d = length(q * float2(0.86, 0.8)) / max(0.05, mix(0.12, 1.15, level));
  float ribbon = 0.5 + 0.5 * sin(q.x * 4.2 + q.y * 2.4 + t * 0.5 + 1.6 * sin(q.y * 3.0 + t * 0.27));
  float g = exp(-d * d * 1.9) * mix(0.72, 1.06, ribbon) * smoothstep(0.0, 0.12, level);
  float3 col = mix(ground, deep, smoothstep(0.01, 0.34, g));
  col = mix(col, mid, smoothstep(0.3, 1.0, g));
  col = mix(col, hot, smoothstep(0.86, 1.12, g));
  float grain = fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
  return half4(half3(col + grain * 0.012), 1.0);
}`);

/** The card's face: a dark ground lit from its foot, fine engraved lines, and a band of light that slides as the card tilts. */
export const FOIL = make(`
uniform float2 size; uniform float2 tilt; uniform float t; uniform float lit;
uniform float3 hot; uniform float3 mid; uniform float3 deep; uniform float3 ground;
half4 main(float2 p) {
  float2 uv = p / size;
  float glow = exp(-pow(length((uv - float2(0.5 - tilt.x * 0.5, 1.08)) * float2(1.0, 1.15)) / 0.72, 2.0) * 1.7);
  float3 col = mix(ground, deep, smoothstep(0.02, 0.45, glow + 0.16));
  col = mix(col, mid, smoothstep(0.42, 1.02, glow));
  col = mix(col, hot, smoothstep(0.94, 1.15, glow));
  float wave = sin(uv.x * 7.0 + tilt.x * 3.0 + sin(uv.y * 5.0 + tilt.y * 3.0) * 1.4);
  float lines = smoothstep(0.55, 1.0, sin((uv.y * size.y / size.x) * 150.0 + wave * 7.0));
  float x = uv.x + uv.y * 0.5 - 0.75 - tilt.x * 1.5 - tilt.y * 0.7 - 0.12 * sin(t * 0.6);
  float band = exp(-x * x * 16.0);
  float edge = exp(-pow(x - 0.34, 2.0) * 90.0);
  float hue = 0.5 + 0.5 * sin(x * 9.0 + uv.y * 4.0);
  float3 foil = mix(hot, mix(mid, float3(1.0), 0.35), hue);
  col += foil * lines * (0.05 + band * 0.42) * lit;
  col += foil * (band * 0.2 + edge * 0.14) * lit;
  float grain = fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453) - 0.5;
  return half4(half3(col + grain * 0.016), 1.0);
}`);

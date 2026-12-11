uniform sampler2D uScreenTex;
uniform float uTime;
uniform float uCrtMix;
uniform float uShutdown;
uniform vec2 uResolution;

varying vec2 vUv;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 barrelDistort(vec2 uv, float amount) {
  vec2 centered = uv * 2.0 - 1.0;
  float r2 = dot(centered, centered);
  centered *= (1.0 - amount * 0.65) * (1.0 + amount * r2 + (amount * 0.30) * r2 * r2);
  return centered * 0.5 + 0.5;
}

void main() {
  vec2 uv = vUv;
  float boost = 1.0;
  float fadeOut = 1.0;

  // Classic 3-stage CRT cathode shutdown animation (0.0 -> 1.0)
  if (uShutdown > 0.0001) {
    // Stage 1 (0.0..0.6): Collapse vertical deflection into bright horizontal phosphor line
    float pY = clamp(uShutdown / 0.6, 0.0, 1.0);
    float scaleY = mix(1.0, 0.009, pY * pY);
    uv.y = (uv.y - 0.5) / scaleY + 0.5;
    boost += pY * 2.4;

    // Stage 2 (0.6..0.9): Collapse horizontal deflection into bright center dot
    if (uShutdown > 0.6) {
      float pX = clamp((uShutdown - 0.6) / 0.3, 0.0, 1.0);
      float scaleX = mix(1.0, 0.014, pX * pX);
      uv.x = (uv.x - 0.5) / scaleX + 0.5;
      boost += pX * 2.8;
    }

    // Stage 3 (0.9..1.0): Decay remaining phosphor spot to pure black
    if (uShutdown > 0.9) {
      float pFade = clamp((uShutdown - 0.9) / 0.1, 0.0, 1.0);
      fadeOut = 1.0 - pFade;
    }
  }

  // Barrel curvature ramps smoothly from 0.0 at frame 0 (uCrtMix = 0)
  vec2 curvedUv = mix(uv, barrelDistort(uv, 0.13), uCrtMix);

  // Black phosphor mask outside curved tube boundary
  if (curvedUv.x < 0.0 || curvedUv.x > 1.0 || curvedUv.y < 0.0 || curvedUv.y > 1.0) {
    gl_FragColor = vec4(0.01, 0.012, 0.016, 1.0);
    #include <colorspace_fragment>
    return;
  }

  // Subtle edge chromatic aberration
  float edgeDist = length(curvedUv - 0.5);
  float caOffset = 0.0032 * uCrtMix * edgeDist;

  float r = texture2D(uScreenTex, vec2(clamp(curvedUv.x + caOffset, 0.0, 1.0), curvedUv.y)).r;
  float g = texture2D(uScreenTex, curvedUv).g;
  float b = texture2D(uScreenTex, vec2(clamp(curvedUv.x - caOffset, 0.0, 1.0), curvedUv.y)).b;
  vec3 color = vec3(r, g, b);

  // Per-row CRT horizontal scanlines
  float scanPhase = sin(curvedUv.y * uResolution.y * 3.14159265);
  float scanline = mix(1.0, 0.84 + 0.16 * scanPhase, uCrtMix);
  color *= scanline;

  // RGB aperture grille phosphor triad mask
  float triad = mod(floor(gl_FragCoord.x), 3.0);
  vec3 grille = vec3(1.0);
  if (triad < 0.5) {
    grille = vec3(1.07, 0.94, 0.94);
  } else if (triad < 1.5) {
    grille = vec3(0.94, 1.07, 0.94);
  } else {
    grille = vec3(0.94, 0.94, 1.07);
  }
  color *= mix(vec3(1.0), grille, uCrtMix * 0.7);

  // Tube glass corner vignette + subtle analog flicker/noise
  vec2 vigCoord = curvedUv * (1.0 - curvedUv.yx);
  float vig = clamp(pow(vigCoord.x * vigCoord.y * 16.0, 0.22), 0.0, 1.0);
  color *= mix(1.0, vig, uCrtMix * 0.85);

  float flicker = 1.0 + 0.015 * sin(uTime * 58.0) * uCrtMix;
  float grain = (hash12(curvedUv * uResolution + uTime * 37.0) - 0.5) * 0.03 * uCrtMix;
  color = color * flicker + grain;

  // Apply shutdown phosphor hot-line luminance boost & fade
  if (uShutdown > 0.0001) {
    vec3 phosphorTint = mix(color, vec3(0.86, 0.95, 1.0), clamp(uShutdown * 0.85, 0.0, 0.9));
    color = phosphorTint * boost * fadeOut;
  }

  gl_FragColor = vec4(max(color, vec3(0.0)), 1.0);
  #include <colorspace_fragment>
}

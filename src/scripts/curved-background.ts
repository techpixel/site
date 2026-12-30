import * as THREE from 'three';

// True 3D world-space curved backdrop surface surrounding the conical helix,
// textured after Figma lLPGIMZ7pCCwwsWLF4vL7p node 251:2509 ("Frame 222").
//
// Geometry: coaxial with the spiral's Y-axis (x = 0, z = 0) as a concave world-space
// cylinder / barrel:
//     x^2 + z^2 + k_y * (y - targetY)^2 = R^2
// Intersected directly using the active Three.js camera's real world position and
// view basis every frame, so orbiting/scrolling/tilting the camera moves past the
// curved dot wall in true 3D perspective.
//
// Each dot is evaluated at its cell center's projected screen height so the fade
// lightens individual dots uniformly (no gradient overlaid across a dot), and
// occasional random dots smoothly flip in 3D to a new shade.

const HAND_BANDS = 24;

// Size of the per-dot texture. About 56 rows are on screen at once; the columns go all the way round the wall.
/** How strongly the dots show against the page. */
const DOT_OPACITY = 0.055;
const CELL_ROWS = 96;
const CELL_MAX_COLS = 512;

// Dots thin out toward page text (the corner wordmark and section nav): gone behind it, then back to full strength over
// a distance that wanders in soft lobes and varies from dot to dot, so no outline forms. It depends only on where a dot
// is, so it can't trail the scroll. All in CSS pixels.
const TEXT_AREAS = 2;
/** Dots centred this close to the text are gone (a dot is about 15px across). */
const TEXT_FADE_CLEAR = 10;
/** The shortest and longest distances, past that, over which dots come back. */
const TEXT_FADE_REACH = [25, 75] as const;
const TEXT_FADE_LOBE_DOTS = 5;
/** Text this close to a screen edge clears the dots out to that edge. */
const TEXT_FADE_EDGE_SNAP = 48;
/** Seconds for the fade to come and go with the text, about as long as the text's own fade-in. */
const TEXT_FADE_SEC = 0.85;

/** A box on screen, in CSS pixels from the canvas's top left. */
export interface ScreenBox {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

const VERTEX_SHADER = /* glsl */ `
	varying vec2 vNdc;

	void main() {
		vNdc = position.xy;
		gl_Position = vec4(position.xy, 0.9999, 1.0);
	}
`;

/**
 * Everything that is the same all over a dot (its blob cluster, colors, flip and fades), worked out once per dot into a
 * small texture: one texel per dot, a column per dot column and a row per visible dot row. Doing it per screen pixel
 * took most of the page's GPU time.
 */
const CELL_FRAGMENT_SHADER = /* glsl */ `
	const float PI = 3.14159265359;
	const float TWO_PI = 6.28318530718;

	// Live world-space camera basis
	uniform vec3 uCameraPos;
	uniform vec3 uCamRight;
	uniform vec3 uCamUp;
	uniform vec3 uCamForward;
	uniform float uAspect;
	uniform float uFovTan;
	uniform float uTargetY;

	// World-space curved surface parameters: x^2 + z^2 + uCurveY * (y - uTargetY)^2 = uRadius^2
	uniform float uRadius;
	uniform float uCurveY;
	uniform float uColsAround;
	uniform float uScaleToGrid;

	// Texture controls (defaults match Figma 251:2509)
	uniform float uOpacity;
	uniform float uBlobClump;
	uniform float uBlobScale;
	uniform float uBlobFill;
	uniform float uBlobEdgeBias;
	uniform float uVariation;
	uniform float uContrast;
	uniform float uSeed;
	uniform float uColorFromIdx;
	uniform float uColorToIdx;
	uniform float uColorFlip;
	uniform float uColorSweepMode;
	uniform float uHandBands[${HAND_BANDS}];
	uniform vec4 uTextBoxes[${TEXT_AREAS}]; // left, top, right, bottom in CSS pixels
	uniform float uTextShown[${TEXT_AREAS}];
	uniform vec2 uViewport;
	uniform float uTricolorEnabled;
	uniform float uColorTransition;
	uniform vec3 uColor1;
	uniform vec3 uColor2;
	uniform vec3 uColor3;
	uniform float uDotColors; // 0: the site's own, one at a time; 1: uDotColor; 2: all three, in regions
	uniform vec3 uDotColor;
	uniform vec3 uBgColor;

	// Per-dot vertical lightness profile (darker at top/bottom, light in center)
	uniform float uCenterStrength;
	uniform float uTopStrength;
	uniform float uBottomStrength;
	uniform float uFadeCurve;

	// Random infrequent subtle dot flipping + scroll glimmer (1px 3D extruded Y-axis flip)
	uniform float uTime;
	uniform float uFlipEnabled;
	uniform float uFlipFrequency;
	uniform float uFlipDuration;
	uniform float uScrollGlimmer;
	uniform float uGlimmerClock;
	uniform float uRimShade;

	uniform float uRowBase; // the dot row in the texture's first row

	layout(location = 0) out vec4 outFace; // the visible face's color, and the flip as a share of a half turn
	layout(location = 1) out vec4 outRimFront; // the edge's front half: color, and strength before lighting
	layout(location = 2) out vec4 outRimBack;

	// Artifact-free 2D hash (Dave Hoskins)
	float cellRand(vec2 c, float seed) {
		vec2 p = c + vec2(seed * 17.31, seed * 31.17);
		vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
		p3 += dot(p3, p3.yzx + 33.33);
		return fract((p3.x + p3.y) * p3.z);
	}

	// How much of its strength a dot keeps this close to the wordmark and nav (0 behind the text, 1 well away)
	float textFade(vec2 cellId, vec2 centerPx) {
		float lobes = max(1.0, floor(uColsAround / ${TEXT_FADE_LOBE_DOTS.toFixed(1)} + 0.5));
		vec2 p = vec2(cellId.x * lobes / uColsAround, cellId.y / ${TEXT_FADE_LOBE_DOTS.toFixed(1)});
		vec2 i = floor(p);
		vec2 f = smoothstep(0.0, 1.0, fract(p));
		float x1 = mod(i.x + 1.0, lobes);
		float lobe = mix(
			mix(cellRand(i, uSeed + 401.3), cellRand(vec2(x1, i.y), uSeed + 401.3), f.x),
			mix(cellRand(vec2(i.x, i.y + 1.0), uSeed + 401.3), cellRand(vec2(x1, i.y + 1.0), uSeed + 401.3), f.x),
			f.y
		);
		float reach = mix(${TEXT_FADE_REACH[0].toFixed(1)}, ${TEXT_FADE_REACH[1].toFixed(1)}, smoothstep(0.2, 0.8, lobe));
		reach *= mix(0.7, 1.3, cellRand(cellId, uSeed + 433.9));

		float keep = 1.0;
		for (int b = 0; b < ${TEXT_AREAS}; b++) {
			vec4 box = uTextBoxes[b];
			float away = length(max(max(box.xy - centerPx, centerPx - box.zw), 0.0));
			float back = clamp((away - ${TEXT_FADE_CLEAR.toFixed(1)}) / reach, 0.0, 1.0);
			keep *= mix(1.0, back, uTextShown[b]);
		}
		return keep;
	}

	float blobCloudAt(vec2 cellId, float layerSeed, float edgeWeight) {
		// Seamless cylindrical metaball blobs: varied organic clusters, denser toward top & bottom
		float macroCols = max(3.0, floor(uColsAround * uBlobScale + 0.5));
		float scaleX = macroCols / max(uColsAround, 1.0);
		vec2 p = vec2(cellId.x * scaleX, cellId.y * uBlobScale);
		vec2 baseCell = floor(p);
		float s = uSeed + layerSeed;

		// Smoothly transition from tightly packed, larger blobs at top/bottom to smaller, spread-out blobs near center
		float edgeBoost = mix(1.0, mix(0.42, 1.9, edgeWeight), uBlobEdgeBias);
		float localFill = clamp(uBlobFill * edgeBoost, 0.14, 1.25);
		// Allow spawnCutoff > 1.16 at edges so every edge cell spawns at full weight (tighter gaps)
		float spawnCutoff = clamp(localFill * 1.45 + 0.18, 0.26, 1.22);
		float baseRadiusScale = mix(0.76, 1.45, clamp(uBlobFill, 0.0, 1.0));
		float radiusScale = baseRadiusScale * mix(1.0, mix(0.46, 1.48, edgeWeight), uBlobEdgeBias);
		float minR = mix(0.28, 0.48, edgeWeight * uBlobEdgeBias);
		float maxR = mix(0.58, 0.74, edgeWeight * uBlobEdgeBias);

		float field = 0.0;
		for (int dy = -1; dy <= 1; dy++) {
			for (int dx = -1; dx <= 1; dx++) {
				vec2 nb = baseCell + vec2(float(dx), float(dy));
				vec2 nbId = vec2(mod(nb.x, macroCols), nb.y);

				// Smooth presence gate so blobs gently emerge/recede when scrolling across center
				float present = cellRand(nbId, s + 3.7);
				float presenceWeight = smoothstep(spawnCutoff + 0.16, spawnCutoff - 0.16, present);
				if (presenceWeight <= 0.001) continue;

				vec2 jitter = vec2(
					cellRand(nbId, s + 17.3),
					cellRand(nbId, s + 43.9)
				);
				vec2 center = nb + 0.1 + 0.8 * jitter;

				float radius = mix(minR, maxR, cellRand(nbId, s + 71.1)) * radiusScale;
				float angle = cellRand(nbId, s + 97.5) * TWO_PI;
				float stretch = mix(0.74, 1.35, cellRand(nbId, s + 123.7));
				float ca = cos(angle);
				float sa = sin(angle);
				vec2 diff = p - center;
				vec2 rot = vec2(ca * diff.x - sa * diff.y, sa * diff.x + ca * diff.y);
				rot.x *= stretch;
				rot.y /= stretch;

				float d = length(rot) / max(radius, 0.05);
				float w = max(0.0, 1.0 - d * d);
				field += w * w * presenceWeight;
			}
		}
		return smoothstep(0.22, 0.44, field);
	}

	float shadeForState(vec2 cellId, vec2 thirdOff, float stateIdx, float edgeWeight) {
		float r = cellRand(cellId + thirdOff + vec2(stateIdx * 19.73, stateIdx * 41.19), uSeed);
		// Alternate lighter/darker variants on each flip so every flip noticeably shifts dot lightness
		float initBand = step(0.5, cellRand(cellId + thirdOff, uSeed + 503.1));
		float band = mod(initBand + abs(stateIdx), 2.0);
		float varied = band < 0.5 ? mix(0.32, 0.66, r) : mix(0.72, 1.18, r);
		float s = mix(0.68, varied, uVariation);
		// Share the same blob formation across tricolor thirds so dots don't vanish on color flips
		float cloud = blobCloudAt(cellId, 5.0, edgeWeight);
		float clumped = mix(s, s * cloud, uBlobClump);
		return pow(clamp(clumped, 0.0, 1.2), uContrast);
	}

	vec3 thirdColor(float idx) {
		if (idx < -0.5) return vec3(0.0);
		if (idx < 0.5) return uColor1;
		if (idx < 1.5) return uColor2;
		return uColor3;
	}

	vec2 thirdOffset(float idx) {
		if (idx < -0.5) return vec2(101.3, 89.7);
		if (idx < 0.5) return vec2(0.0);
		if (idx < 1.5) return vec2(31.7, 17.3);
		return vec2(67.1, 53.9);
	}

	// The three colors as the blobs of a mesh gradient. Taken from where a dot is in space, so they meet around the back.
	vec3 regionColor(vec3 pos) {
		vec3 q = pos * 0.2;
		float drift = uTime * 0.06;
		q += 0.8 * sin(q.yzx * 1.3 + vec3(0.7, 2.9, 4.4) + drift);
		q += 0.4 * sin(q.zxy * 2.1 + vec3(5.1, 1.3, 3.6) - drift);
		vec3 pull = vec3(
			sin(dot(q, vec3(1.1, 0.8, 0.5)) + 0.4),
			sin(dot(q, vec3(-0.7, 1.2, 0.6)) + 2.5),
			sin(dot(q, vec3(0.6, -0.9, 1.1)) + 4.6)
		);
		// The strongest wins, with a soft border.
		vec3 share = exp(pull * 6.0);
		share /= share.x + share.y + share.z;
		return uColor1 * share.x + uColor2 * share.y + uColor3 * share.z;
	}

	float readHandBand(int idx) {
		float val = 0.0;
		for (int i = 0; i < ${HAND_BANDS}; i++) {
			if (i == idx) val = uHandBands[i];
		}
		return val;
	}

	// How strongly a dot's edge shows, before the lighting around it
	float rimStrength(vec3 color, float shade, float lightnessFade) {
		float contrast = max(length(uBgColor - color) / 1.7320508, 0.16);
		return max(0.35, shade) * lightnessFade * uOpacity * mix(1.0, 1.0 / contrast, 0.72) * uRimShade;
	}

	void main() {
		// This texel's dot; its column is already wrapped at the +/-PI seam.
		vec2 cell = floor(gl_FragCoord.xy) + vec2(0.0, uRowBase);
		vec2 cellId = cell;
		float ky = max(uCurveY, 0.0);

		// Reconstruct the exact 3D world position of THIS CELL'S CENTER so both blob density
		// and vertical lightness vary uniformly per dot rather than overlaying a gradient across a dot.
		float cellTheta = ((cell.x + 0.5) / uColsAround - 0.5) * TWO_PI;
		float cellArcY = (cell.y + 0.5) / uScaleToGrid;
		vec3 cellWorldPos;
		if (ky > 1e-4) {
			float sk = sqrt(ky);
			float cellPhi = clamp((cellArcY - uTargetY) * sk / uRadius, -1.52, 1.52);
			float cellR = uRadius * cos(cellPhi);
			float cellDy = (uRadius / sk) * sin(cellPhi);
			cellWorldPos = vec3(cellR * sin(cellTheta), uTargetY + cellDy, cellR * cos(cellTheta));
		} else {
			cellWorldPos = vec3(uRadius * sin(cellTheta), cellArcY, uRadius * cos(cellTheta));
		}

		vec3 toCell = cellWorldPos - uCameraPos;
		float projZ = dot(toCell, uCamForward);
		float projX = dot(toCell, uCamRight);
		float projY = dot(toCell, uCamUp);
		float cellNdcX = projX / (max(projZ, 1e-4) * uAspect * uFovTan);
		float cellNdcY = projY / (max(projZ, 1e-4) * uFovTan);
		float cellScreenX = clamp(cellNdcX * 0.5 + 0.5, 0.0, 1.0);
		float cellScreenY = cellNdcY * 0.5 + 0.5;
		float edgeWeight = pow(clamp(abs(cellScreenY * 2.0 - 1.0), 0.0, 1.0), 1.05);

		// Ambient cycle timing (shared across all three thirds for pop-free transitions)
		float ambientTheta = 0.0;
		float cycleIdx = 0.0;
		if (uFlipEnabled > 0.5 && uFlipFrequency > 0.001) {
			float densityScale = max(1.0, (uColsAround * uColsAround) / 10400.0);
			float baseInterval = 640.0 * densityScale * pow(0.025, uFlipFrequency);
			float cellJitter = 0.45 + 1.35 * cellRand(cellId, uSeed + 7.13);
			float period = max(uFlipDuration * 2.0, baseInterval * cellJitter);
			float phase = cellRand(cellId, uSeed + 23.47);
			float cycleTime = uTime / period + phase;
			cycleIdx = floor(cycleTime);
			float localSec = fract(cycleTime) * period;

			if (localSec < uFlipDuration) {
				float p = clamp(localSec / max(uFlipDuration, 0.05), 0.0, 1.0);
				float ease = p * p * (3.0 - 2.0 * p);
				ambientTheta = ease * PI;
			}
		}

		// Scroll glimmer: sparse dots flip in 3D during scroll to a darker/lighter variant of their color
		float glimmerTheta = 0.0;
		float glimmerCount = 0.0;
		bool inGlimmerFlip = false;
		if (uScrollGlimmer > 0.001 && uGlimmerClock > 0.0001) {
			float epoch = floor(uGlimmerClock);
			float epochFrac = fract(uGlimmerClock);
			float stride = max(4.0, floor(mix(5.0, 16.0, cellRand(cellId, uSeed + 301.1)) / max(uScrollGlimmer, 0.08)));
			float offset = floor(cellRand(cellId, uSeed + 317.7) * stride);
			glimmerCount = floor((epoch + offset) / stride);

			if (mod(epoch + offset, stride) < 0.5 && epochFrac > 0.0001) {
				float delay = cellRand(cellId + vec2(epoch * 7.3, 1.9), uSeed + 349.3) * 0.36;
				float p = clamp((epochFrac - delay) / 0.6, 0.0, 1.0);
				if (p > 0.0001 && p < 0.9999) {
					inGlimmerFlip = true;
					float ease = p * p * (3.0 - 2.0 * p);
					glimmerTheta = ease * PI;
				} else if (p <= 0.0001) {
					// Not started yet in this epoch: still showing the previous shade
					glimmerCount -= 1.0;
				}
			}
		}

		// Real-time tricolor wave (1st fourth tied to PH1 wordmark anim; next three fixed tricolors;
		// always completes full 180 deg flip and never settles mid-flip).
		float flipTheta = inGlimmerFlip ? glimmerTheta : ambientTheta;
		vec3 frontColor = uColor1;
		vec3 backColor = uColor1;
		vec2 frontOff = vec2(0.0);
		vec2 backOff = vec2(0.0);
		bool inColorFlip = false;
		bool frontIsWhite = false;
		bool backIsWhite = false;

		if (uTricolorEnabled > 0.5) {
			if (uColorFlip < 0.9999 && abs(uColorFromIdx - uColorToIdx) > 0.5) {
				float staggerSpan;
				float stagger;
				if (uColorSweepMode > 0.5) {
					// Left-to-right sweep matching PH1 wordmark's slight top-down diagonal wave
					staggerSpan = 0.62;
					float sx = cellScreenX;
					float sy = 1.0 - clamp(cellScreenY, 0.0, 1.0);
					float jitter = cellRand(cellId, uSeed + 91.13);
					float sweepCoord = clamp(sx * 0.84 + sy * 0.10 + jitter * 0.06, 0.0, 1.0);
					stagger = sweepCoord * staggerSpan;
				} else {
					staggerSpan = clamp(uColorTransition * 3.0, 0.05, 0.45);
					stagger = cellRand(cellId, uSeed + 91.13) * staggerSpan;
				}
				float dotSpan = max(1.0 - staggerSpan, 0.25);
				float p = clamp((uColorFlip - stagger) / dotSpan, 0.0, 1.0);
				if (p > 0.0001 && p < 0.9999) {
					inColorFlip = true;
					float ease = p * p * (3.0 - 2.0 * p);
					flipTheta = ease * PI;
					frontColor = thirdColor(uColorFromIdx);
					backColor = thirdColor(uColorToIdx);
					frontOff = thirdOffset(uColorFromIdx);
					backOff = thirdOffset(uColorToIdx);
				} else if (p <= 0.0001) {
					frontColor = thirdColor(uColorFromIdx);
					backColor = frontColor;
					frontOff = thirdOffset(uColorFromIdx);
					backOff = frontOff;
				} else {
					frontColor = thirdColor(uColorToIdx);
					backColor = frontColor;
					frontOff = thirdOffset(uColorToIdx);
					backOff = frontOff;
				}
			} else {
				frontColor = thirdColor(uColorToIdx);
				backColor = frontColor;
				frontOff = thirdOffset(uColorToIdx);
				backOff = frontOff;
			}
		}

		// Dots keep their color through every flip, which then only changes their shade.
		if (uDotColors > 1.5) {
			frontColor = regionColor(cellWorldPos);
			backColor = frontColor;
		} else if (uDotColors > 0.5) {
			frontColor = uDotColor;
			backColor = uDotColor;
		}

		float totalState = cycleIdx + glimmerCount;
		float frontShade;
		float backShade;
		if (inColorFlip) {
			frontShade = shadeForState(cellId, frontOff, totalState, edgeWeight);
			backShade = shadeForState(cellId, backOff, totalState, edgeWeight);
		} else if (inGlimmerFlip || ambientTheta > 0.001) {
			frontShade = shadeForState(cellId, frontOff, totalState - 1.0, edgeWeight);
			backShade = shadeForState(cellId, backOff, totalState, edgeWeight);
		} else {
			frontShade = shadeForState(cellId, frontOff, totalState, edgeWeight);
			backShade = frontShade;
		}

		// Hand rise clear wave: per-band real-time flip-to-white following the rising hand
		// (each band always settles cleanly at 0 or 1, so dots never freeze mid-flip).
		float bandY = clamp(cellScreenY + (cellRand(cellId, uSeed + 193.7) - 0.5) * 0.07, 0.0, 0.999);
		int bandIdx = int(floor(bandY * ${HAND_BANDS.toFixed(1)}));
		float bandP = readHandBand(bandIdx);
		if (bandP > 0.0001) {
			float bandStagger = cellRand(cellId, uSeed + 227.3) * 0.28;
			float handFlipP = clamp((bandP - bandStagger) / 0.72, 0.0, 1.0);
			if (handFlipP > 0.0001) {
				bool curBack = cos(flipTheta) < 0.0;
				frontColor = curBack ? backColor : frontColor;
				frontShade = curBack ? backShade : frontShade;
				frontIsWhite = curBack ? backIsWhite : frontIsWhite;
				backColor = uBgColor;
				backShade = 0.0;
				backIsWhite = true;
				float ease = handFlipP * handFlipP * (3.0 - 2.0 * handFlipP);
				flipTheta = ease * PI;
			}
		}

		float c = cos(flipTheta);
		float s = sin(flipTheta);

		// Per-dot vertical lightness profile: darker at top/bottom edges, lighter in center (no center fade-out)
		float tTop = clamp((cellScreenY - 0.5) * 2.0, 0.0, 1.0);
		float tBot = clamp((0.5 - cellScreenY) * 2.0, 0.0, 1.0);
		float lightnessFade = cellScreenY >= 0.5
			? mix(uCenterStrength, uTopStrength, pow(tTop, uFadeCurve))
			: mix(uCenterStrength, uBottomStrength, pow(tBot, uFadeCurve));

		lightnessFade *= textFade(cellId, vec2(cellScreenX, 1.0 - cellScreenY) * uViewport);

		// Face color & uniform lightness (tilted face deepens subtly as it turns)
		bool showingBack = c < 0.0;
		bool faceIsWhite = showingBack ? backIsWhite : frontIsWhite;
		vec3 faceColor = showingBack ? backColor : frontColor;
		float faceShade = showingBack ? backShade : frontShade;
		float faceStrength = 0.0;
		if (!faceIsWhite) {
			float faceContrast = max(length(uBgColor - faceColor) / 1.7320508, 0.16);
			float faceBalance = mix(1.0, 1.0 / faceContrast, 0.72);
			float faceTiltBoost = 1.0 + 0.25 * s;
			faceStrength = clamp(faceShade * lightnessFade * uOpacity * faceBalance * faceTiltBoost, 0.0, 1.0);
		}

		// As a share of a half turn, so a finished flip is stored exactly.
		outFace = vec4(mix(uBgColor, faceColor, faceStrength), flipTheta / PI);
		outRimFront = vec4(frontColor * 0.78, frontIsWhite ? 0.0 : rimStrength(frontColor, frontShade, lightnessFade));
		outRimBack = vec4(backColor * 0.78, backIsWhite ? 0.0 : rimStrength(backColor, backShade, lightnessFade));
	}
`;

const FRAGMENT_SHADER = /* glsl */ `
	const float PI = 3.14159265359;
	const float TWO_PI = 6.28318530718;

	// Live world-space camera basis
	uniform vec3 uCameraPos;
	uniform vec3 uCamRight;
	uniform vec3 uCamUp;
	uniform vec3 uCamForward;
	uniform float uAspect;
	uniform float uFovTan;
	uniform float uTargetY;

	// World-space curved surface parameters: x^2 + z^2 + uCurveY * (y - uTargetY)^2 = uRadius^2
	uniform float uRadius;
	uniform float uCurveY;
	uniform float uColsAround;
	uniform float uScaleToGrid;

	// Texture controls (defaults match Figma 251:2509)
	uniform float uDotRadius;
	uniform float uDotSoftness;
	uniform vec3 uBgColor;

	// Random infrequent subtle dot flipping + scroll glimmer (1px 3D extruded Y-axis flip)
	uniform float uExtrudePx;
	uniform float uPixelRatio;

	// Per-dot values from CELL_FRAGMENT_SHADER
	uniform sampler2D uFaceMap;
	uniform sampler2D uRimFrontMap;
	uniform sampler2D uRimBackMap;
	uniform float uRowBase;

	varying vec2 vNdc;

	void main() {
		// Exact world-space ray from the Three.js camera
		vec3 dir = normalize(
			uCamForward +
			vNdc.x * (uAspect * uFovTan) * uCamRight +
			vNdc.y * uFovTan * uCamUp
		);

		// Intersect ray with world-space cylinder/barrel:
		//     x^2 + z^2 + uCurveY * (y - uTargetY)^2 = uRadius^2
		vec3 relOrigin = vec3(uCameraPos.x, uCameraPos.y - uTargetY, uCameraPos.z);
		float ky = max(uCurveY, 0.0);

		float A = dir.x * dir.x + dir.z * dir.z + ky * dir.y * dir.y;
		float B = 2.0 * (relOrigin.x * dir.x + relOrigin.z * dir.z + ky * relOrigin.y * dir.y);
		float C = relOrigin.x * relOrigin.x + relOrigin.z * relOrigin.z + ky * relOrigin.y * relOrigin.y - uRadius * uRadius;

		float disc = max(B * B - 4.0 * A * C, 0.0);
		// Far (+) root always selects the concave interior wall behind the spiral
		float t = (-B + sqrt(disc)) / max(2.0 * A, 1e-6);
		vec3 hit = uCameraPos + t * dir;

		// Seam-free 360-degree cylindrical azimuth coordinate in integer columns
		float worldTheta = atan(hit.x, hit.z); // [-PI, PI]
		float uCol = (worldTheta / TWO_PI + 0.5) * uColsAround;

		// True world-space vertical arc coordinate along the curved wall
		float dyRel = hit.y - uTargetY;
		float rHoriz = max(length(hit.xz), 1e-4);
		float worldArcY = hit.y;
		if (ky > 1e-4) {
			float sk = sqrt(ky);
			float phi = atan(sk * dyRel, rHoriz);
			worldArcY = uTargetY + (uRadius / sk) * phi;
		}
		float vRow = worldArcY * uScaleToGrid;

		vec2 cell = floor(vec2(uCol, vRow));
		vec2 local = fract(vec2(uCol, vRow)) - 0.5;
		// Wrap column index cleanly across the +/-PI seam
		vec2 cellId = vec2(mod(cell.x, uColsAround), cell.y);

		// Branch-cut-free derivative for crisp AA across the +/-PI seam
		vec2 unitXZ = hit.xz / rHoriz;
		float duCol = length(fwidth(unitXZ)) * (uColsAround / TWO_PI);
		float dvRow = fwidth(vRow);
		float baseAa = max(max(duCol, dvRow) * 0.75, 0.0025);

		ivec2 texel = ivec2(cellId.x, clamp(cell.y - uRowBase, 0.0, ${(CELL_ROWS - 1).toFixed(1)}));
		vec4 face = texelFetch(uFaceMap, texel, 0);
		float flipTheta = face.a * PI;

		// Analytical 3D extruded circular disc rotated by flipTheta around the vertical Y-axis
		float c = cos(flipTheta);
		float s = sin(flipTheta);
		float signC = c >= 0.0 ? 1.0 : -1.0;
		float absC = abs(c);

		float aa = baseAa;
		float soft = aa + uDotSoftness * 0.25;
		float capMask = 0.0;
		float rimMask = 0.0;
		float rimZNorm = 0.0;
		float rimLight = 0.5;

		if (s < 1e-4) {
			float dist = length(local);
			capMask = 1.0 - smoothstep(uDotRadius - soft, uDotRadius + aa, dist);
		} else {
			// Extrude width specified in CSS pixels (default 1px wafer thickness)
			float halfThick = clamp(0.5 * uExtrudePx * uPixelRatio * max(duCol, 0.002), 0.004, 0.25);
			float maxHalfX = absC * uDotRadius + s * halfThick;
			float fitScale = maxHalfX > 0.495 ? (0.495 / maxHalfX) : 1.0;
			float coinR = uDotRadius * fitScale;
			float coinH = halfThick * fitScale;

			// Visible flat circular face (front when cos >= 0, back when cos < 0)
			float rx = absC * coinR;
			if (rx > 0.002) {
				float faceCenterX = signC * s * coinH;
				vec2 pCap = vec2(local.x - faceCenterX, local.y);
				vec2 q = pCap / vec2(rx, coinR);
				float k0 = length(q);
				float k1 = length(q / vec2(rx, coinR));
				float sdCap = k0 > 1e-5 ? k0 * (k0 - 1.0) / max(k1, 1e-5) : -min(rx, coinR);
				capMask = 1.0 - smoothstep(-soft, aa, sdCap);
			}

			// 3D extruded cylindrical rim connecting front and back faces
			float xChord = sqrt(max(coinR * coinR - local.y * local.y, 0.0));
			float rimCenterX = -c * xChord;
			float rimHalfW = max(s * coinH, aa * 0.65);
			float sdRimX = abs(local.x - rimCenterX) - rimHalfW;
			float sdRimY = abs(local.y) - coinR;
			float sdRim = length(max(vec2(sdRimX, sdRimY), 0.0)) + min(max(sdRimX, sdRimY), 0.0);
			rimMask = 1.0 - smoothstep(-aa * 0.6, aa * 0.6, sdRim);

			// Normalized depth along coin thickness (+1 = front face, -1 = back face)
			rimZNorm = clamp((local.x - rimCenterX) / max(rimHalfW, 1e-4), -1.0, 1.0);
			// True rotated 3D cylindrical normal for extruded edge lighting
			vec3 rimNormal = normalize(vec3(-c * xChord / max(coinR, 1e-4), local.y / max(coinR, 1e-4), s * xChord / max(coinR, 1e-4)));
			vec3 lightDir = normalize(vec3(-0.35, 0.55, 0.76));
			rimLight = clamp(dot(rimNormal, lightDir) * 0.5 + 0.5, 0.0, 1.0);
		}

		vec3 rimRgb = uBgColor;
		// A resting dot shows a little of it too, in its antialiased outline.
		if (capMask < 1.0) {
			// Extruded 3D rim color (front half = front color, back half = back color, with 3D cylindrical lighting)
			vec4 rim = rimZNorm < 0.0 ? texelFetch(uRimBackMap, texel, 0) : texelFetch(uRimFrontMap, texel, 0);
			rimRgb = mix(uBgColor, rim.rgb, clamp(rim.a * mix(1.35, 0.72, rimLight), 0.0, 1.0));
		}

		// Composite extruded rim behind visible face
		float coinMask = max(capMask, rimMask);
		vec3 coinRgb = mix(rimRgb, face.rgb, capMask);
		gl_FragColor = vec4(mix(uBgColor, coinRgb, coinMask), 1.0);
	}
`;

export type DotColors = 'auto' | 'custom' | 'all';

export class CurvedBackground {
	readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
	private readonly material: THREE.ShaderMaterial;
	private readonly cellMaterial: THREE.ShaderMaterial;
	private readonly cellTarget = new THREE.WebGLRenderTarget(CELL_MAX_COLS, CELL_ROWS, {
		count: 3,
		type: THREE.HalfFloatType,
		minFilter: THREE.NearestFilter,
		magFilter: THREE.NearestFilter,
		depthBuffer: false,
	});
	private readonly cellScene = new THREE.Scene();
	private readonly cellCamera = new THREE.Camera();

	private readonly camRight = new THREE.Vector3();
	private readonly camUp = new THREE.Vector3();
	private readonly camForward = new THREE.Vector3();
	private readonly cornerDir = new THREE.Vector3();

	private readonly desiredRadius = 11;
	private readonly gridRows = 56;
	private readonly curveY = 0;
	private readonly flipEnabled = true;
	private readonly flipFrequency = 0.22;
	private readonly flipDuration = 0.55;
	private readonly scrollGlimmer = 0.35;
	private readonly colorTransition = 0.08;
	private animTime = 0;
	private glimmerClock = 0;
	private glimmerTarget = 0;
	private lastScrollProgress: number | null = null;
	private colorFromIdx = -1;
	private colorToIdx = -1;
	private colorFlipProgress = 1;
	private colorSweepMode = 1;
	private colorInitialized = false;
	private handClear = 0;
	private readonly handBands = new Float32Array(HAND_BANDS);
	private readonly textBoxes = Array.from({ length: TEXT_AREAS }, () => new THREE.Vector4());
	private readonly textShown = new Float32Array(TEXT_AREAS);
	private readonly textShownTarget = new Float32Array(TEXT_AREAS);

	constructor() {
		const geometry = new THREE.PlaneGeometry(2, 2);
		this.material = new THREE.ShaderMaterial({
			vertexShader: VERTEX_SHADER,
			fragmentShader: FRAGMENT_SHADER,
			depthTest: false,
			depthWrite: false,
			transparent: false,
			uniforms: {
				uCameraPos: { value: new THREE.Vector3(0, 3.5, 19.9) },
				uCamRight: { value: new THREE.Vector3(1, 0, 0) },
				uCamUp: { value: new THREE.Vector3(0, 1, 0) },
				uCamForward: { value: new THREE.Vector3(0, 0, -1) },
				uAspect: { value: 16 / 9 },
				uFovTan: { value: Math.tan((34.6 * Math.PI) / 360) },
				uTargetY: { value: 0 },

				uRadius: { value: 11 },
				uCurveY: { value: 0 },
				uColsAround: { value: 204 },
				uScaleToGrid: { value: 2.96 },

				uOpacity: { value: DOT_OPACITY },
				uDotRadius: { value: 0.5 },
				uDotSoftness: { value: 0 },
				uBlobClump: { value: 1 },
				uBlobScale: { value: 0.085 },
				uBlobFill: { value: 0.5 },
				uBlobEdgeBias: { value: 0.65 },
				uVariation: { value: 1 },
				uContrast: { value: 1 },
				uSeed: { value: 42 },
				uColorFromIdx: { value: -1 },
				uColorToIdx: { value: -1 },
				uColorFlip: { value: 1 },
				uColorSweepMode: { value: 1 },
				uHandBands: { value: new Float32Array(HAND_BANDS) },
				uTextBoxes: { value: [] },
				uTextShown: { value: [] },
				uViewport: { value: new THREE.Vector2(1, 1) },
				uTricolorEnabled: { value: 1 },
				uColorTransition: { value: 0.08 },
				uColor1: { value: new THREE.Vector3(0xeb / 255, 0x89 / 255, 0x96 / 255) },
				uColor2: { value: new THREE.Vector3(0x4f / 255, 0x79 / 255, 0x95 / 255) },
				uColor3: { value: new THREE.Vector3(0xf8 / 255, 0xbd / 255, 0xaf / 255) },
				uDotColors: { value: 0 },
				uDotColor: { value: new THREE.Vector3() },
				uBgColor: { value: new THREE.Vector3(1, 1, 1) },

				uCenterStrength: { value: 0.42 },
				uTopStrength: { value: 1 },
				uBottomStrength: { value: 1 },
				uFadeCurve: { value: 1.5 },

				uTime: { value: 0 },
				uFlipEnabled: { value: 1 },
				uFlipFrequency: { value: 0.22 },
				uFlipDuration: { value: 0.55 },
				uScrollGlimmer: { value: 0.35 },
				uGlimmerClock: { value: 0 },
				uExtrudePx: { value: 1 },
				uPixelRatio: { value: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1 },
				uRimShade: { value: 2.4 },

				uRowBase: { value: 0 },
				uFaceMap: { value: this.cellTarget.textures[0] },
				uRimFrontMap: { value: this.cellTarget.textures[1] },
				uRimBackMap: { value: this.cellTarget.textures[2] },
			},
		});

		this.material.uniforms.uHandBands.value = this.handBands;
		this.material.uniforms.uTextBoxes.value = this.textBoxes;
		this.material.uniforms.uTextShown.value = this.textShown;
		// The per-dot pass takes the same uniforms, minus its own output.
		const { uFaceMap, uRimFrontMap, uRimBackMap, ...cellUniforms } = this.material.uniforms;
		this.cellMaterial = new THREE.ShaderMaterial({
			glslVersion: THREE.GLSL3,
			vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
			fragmentShader: CELL_FRAGMENT_SHADER,
			depthTest: false,
			depthWrite: false,
			blending: THREE.NoBlending,
			uniforms: cellUniforms,
		});
		const cellMesh = new THREE.Mesh(geometry, this.cellMaterial);
		cellMesh.frustumCulled = false;
		this.cellScene.add(cellMesh);
		this.mesh = new THREE.Mesh(geometry, this.material);
		this.mesh.frustumCulled = false;
		this.mesh.renderOrder = -100;
	}

	private get glimmerSettleGoal(): number {
		return Math.ceil(this.glimmerTarget - 1e-4);
	}

	private handBandTarget(index: number): number {
		if (this.handClear <= 0.001) return 0;
		if (this.handClear >= 0.99) return 1;
		// Give the fingertips a slight lead; top rows clear just as the hand finishes rising.
		const waveY = THREE.MathUtils.lerp(-0.18, 1.06, this.handClear);
		return (index + 0.5) / HAND_BANDS <= waveY ? 1 : 0;
	}

	private get hasPendingHandBands(): boolean {
		for (let i = 0; i < HAND_BANDS; i++) {
			if (Math.abs(this.handBands[i] - this.handBandTarget(i)) > 1e-4) return true;
		}
		return false;
	}

	/** While held, the wall keeps its size and its dots, wherever the camera goes, rather than being fitted to the view. */
	held = false;

	/** The page the dots lie on. */
	setPageColor(color: THREE.Color): void {
		this.setColorUniform('uBgColor', color);
	}

	/** `auto`: the site's own, one at a time along with the wordmark; `all`: its three at once, in drifting regions. `strength` is a share of the usual. */
	setDotColors(colors: DotColors, custom: THREE.Color, strength: number): void {
		const u = this.material.uniforms;
		u.uDotColors.value = { auto: 0, custom: 1, all: 2 }[colors];
		this.setDotStrength(strength);
		this.setColorUniform('uDotColor', custom);
	}

	/** How strongly the dots show, as a share of the usual. */
	setDotStrength(strength: number): void {
		this.material.uniforms.uOpacity.value = DOT_OPACITY * strength;
	}

	private setColorUniform(name: 'uBgColor' | 'uDotColor', color: THREE.Color) {
		// The shaders write their colors out as they are, so in sRGB. Both passes share the uniforms.
		const { r, g, b } = color.clone().convertLinearToSRGB();
		(this.material.uniforms[name].value as THREE.Vector3).set(r, g, b);
	}

	/** Where each piece of page text is, in CSS pixels from the canvas's top left (null while it's hidden). */
	setTextBoxes(boxes: readonly (ScreenBox | null)[], width: number, height: number): void {
		(this.material.uniforms.uViewport.value as THREE.Vector2).set(width, height);
		for (let i = 0; i < TEXT_AREAS; i++) {
			const box = boxes[i] ?? null;
			this.textShownTarget[i] = box ? 1 : 0;
			if (!box) continue;
			// Text near a screen edge clears past it, so no dots are left in the strip between.
			this.textBoxes[i].set(
				box.left < TEXT_FADE_EDGE_SNAP ? -TEXT_FADE_EDGE_SNAP : box.left,
				box.top < TEXT_FADE_EDGE_SNAP ? -TEXT_FADE_EDGE_SNAP : box.top,
				box.right > width - TEXT_FADE_EDGE_SNAP ? width + TEXT_FADE_EDGE_SNAP : box.right,
				box.bottom > height - TEXT_FADE_EDGE_SNAP ? height + TEXT_FADE_EDGE_SNAP : box.bottom,
			);
		}
	}

	get isAnimating(): boolean {
		if (!this.mesh.visible) return false;
		const ambientActive = this.flipEnabled && this.flipFrequency > 0.001;
		const glimmerActive = this.scrollGlimmer > 0.001 && this.glimmerClock < this.glimmerSettleGoal - 1e-4;
		const colorFlipActive = this.colorFlipProgress < 1 - 1e-4;
		return ambientActive || glimmerActive || colorFlipActive || this.hasPendingHandBands;
	}

	update(dt: number): boolean {
		if (!this.isAnimating) return false;
		const u = this.material.uniforms;
		let changed = false;

		if (this.flipEnabled && this.flipFrequency > 0.001) {
			this.animTime += dt;
			u.uTime.value = this.animTime;
			changed = true;
		}

		if (this.scrollGlimmer > 0.001) {
			const goal = this.glimmerSettleGoal;
			if (this.glimmerClock < goal - 1e-4) {
				// Advance at steady real-time speed so every scroll-triggered flip completes its full 180 deg turn
				const epochSec = Math.max(0.25, this.flipDuration / 0.6);
				const backlog = Math.max(1, goal - this.glimmerClock);
				const step = (dt / epochSec) * Math.min(2.2, 0.85 + 0.35 * backlog);
				this.glimmerClock = Math.min(goal, this.glimmerClock + step);
				if (this.glimmerClock >= goal - 1e-4) {
					this.glimmerClock = goal;
					this.glimmerTarget = goal;
				}
				u.uGlimmerClock.value = this.glimmerClock;
				changed = true;
			}
		}

		if (this.colorFlipProgress < 1 - 1e-4) {
			const staggerSpan =
				this.colorSweepMode > 0.5
					? 0.62
					: THREE.MathUtils.clamp(this.colorTransition * 3, 0.05, 0.45);
			const dotSpan = Math.max(1 - staggerSpan, 0.25);
			const waveSec = Math.max(0.2, this.flipDuration / dotSpan);
			this.colorFlipProgress = Math.min(1, this.colorFlipProgress + dt / waveSec);
			if (this.colorFlipProgress >= 1 - 1e-4) {
				this.colorFlipProgress = 1;
				this.colorFromIdx = this.colorToIdx;
				u.uColorFromIdx.value = this.colorFromIdx;
			}
			u.uColorFlip.value = this.colorFlipProgress;
			changed = true;
		}

		const fadeStep = dt / TEXT_FADE_SEC;
		for (let i = 0; i < TEXT_AREAS; i++) {
			const cur = this.textShown[i];
			this.textShown[i] = this.textShownTarget[i] > cur ? Math.min(1, cur + fadeStep) : Math.max(this.textShownTarget[i], cur - fadeStep);
			if (this.textShown[i] !== cur) changed = true;
		}

		const bandSec = Math.max(0.2, this.flipDuration / 0.72);
		const bandStep = dt / bandSec;
		for (let i = 0; i < HAND_BANDS; i++) {
			const target = this.handBandTarget(i);
			const cur = this.handBands[i];
			if (Math.abs(cur - target) > 1e-4) {
				this.handBands[i] = target > cur ? Math.min(1, cur + bandStep) : Math.max(0, cur - bandStep);
				changed = true;
			}
		}

		return changed;
	}

	syncCamera(
		camera: THREE.PerspectiveCamera,
		target: THREE.Vector3,
		scrollProgress = 0,
		handClear = 0,
		wordmarkPaletteIndex?: number,
	): void {
		camera.updateMatrixWorld();
		const u = this.material.uniforms;

		// Extract exact camera basis vectors from camera.matrixWorld
		this.camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
		this.camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
		this.camForward.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();

		const fovTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
		const aspect = camera.aspect;
		const ox = camera.position.x;
		const oy = camera.position.y - target.y;
		const oz = camera.position.z;
		const camDist = Math.hypot(ox, oy, oz);
		const ky = Math.max(0, this.curveY);

		// Compute the exact minimum radius R such that all 4 viewport corner rays intersect
		// x^2 + z^2 + ky * (y - targetY)^2 = R^2 cleanly without missing at any aspect ratio.
		const origQuad = ox * ox + oz * oz + ky * oy * oy;
		let minSafeR2 = 0;
		for (const sx of [-1, 1]) {
			for (const sy of [-1, 1]) {
				this.cornerDir
					.copy(this.camForward)
					.addScaledVector(this.camRight, sx * aspect * fovTan)
					.addScaledVector(this.camUp, sy * fovTan)
					.normalize();
				const dx = this.cornerDir.x;
				const dy = this.cornerDir.y;
				const dz = this.cornerDir.z;
				const a = dx * dx + dz * dz + ky * dy * dy;
				const bHalf = ox * dx + oz * dz + ky * oy * dy;
				if (a > 1e-6) {
					const r2 = origQuad - (bHalf * bHalf) / a;
					if (r2 > minSafeR2) minSafeR2 = r2;
				}
			}
		}
		const minSafeR = Math.sqrt(Math.max(0, minSafeR2)) * 1.03;
		const depthRatio = Math.max(1, camDist / 20.22);
		const radius = this.held ? u.uRadius.value : Math.max(this.desiredRadius * depthRatio, minSafeR);

		// Keep apparent dot row height matching gridRows across radius and screen sizes
		const refHalfHeight = (camDist + radius) * fovTan;
		const scaleToGrid = this.held ? u.uScaleToGrid.value : (this.gridRows * 0.5) / Math.max(refHalfHeight, 1e-4);
		const colsAround = this.held ? u.uColsAround.value : Math.min(CELL_MAX_COLS, Math.max(12, Math.round(2 * Math.PI * radius * scaleToGrid)));

		(u.uCameraPos.value as THREE.Vector3).copy(camera.position);
		(u.uCamRight.value as THREE.Vector3).copy(this.camRight);
		(u.uCamUp.value as THREE.Vector3).copy(this.camUp);
		(u.uCamForward.value as THREE.Vector3).copy(this.camForward);
		u.uAspect.value = aspect;
		u.uFovTan.value = fovTan;
		const clampedScroll = THREE.MathUtils.clamp(scrollProgress, 0, 1);
		if (this.lastScrollProgress !== null && this.scrollGlimmer > 0.001) {
			const scrollDelta = Math.abs(clampedScroll - this.lastScrollProgress);
			if (scrollDelta > 1e-5) {
				this.glimmerTarget = Math.max(this.glimmerTarget, this.glimmerClock) + scrollDelta * 24;
			}
		}
		this.lastScrollProgress = clampedScroll;

		// Split scroll into 4ths:
		//   1st fourth (0..0.25): tied live to PH1 wordmark animation (-1 black, 0 Pink, 1 Peach -> slot 2, 2 Slate Blue -> slot 1)
		//   2nd fourth (0.25..0.50): fixed Color 1 (Pink)
		//   3rd fourth (0.50..0.75): fixed Color 2 (Slate Blue)
		//   4th fourth (0.75..1.00): fixed Color 3 (Peach)
		const mapWordmarkSlot = (idx: number): number => {
			if (idx < 0) return -1;
			if (idx === 1) return 2; // WORDMARK_PALETTE[1] Peach -> uColor3
			if (idx === 2) return 1; // WORDMARK_PALETTE[2] Slate Blue -> uColor2
			return 0; // WORDMARK_PALETTE[0] Pink -> uColor1
		};
		const inFirstFourth = clampedScroll < 0.25;
		let targetSlot: number;
		if (inFirstFourth) {
			targetSlot = wordmarkPaletteIndex !== undefined ? mapWordmarkSlot(wordmarkPaletteIndex) : 0;
		} else if (clampedScroll < 0.5) {
			targetSlot = 0;
		} else if (clampedScroll < 0.75) {
			targetSlot = 1;
		} else {
			targetSlot = 2;
		}

		if (!this.colorInitialized && wordmarkPaletteIndex !== undefined) {
			this.colorInitialized = true;
			this.colorFromIdx = targetSlot;
			this.colorToIdx = targetSlot;
			this.colorFlipProgress = 1;
			this.colorSweepMode = inFirstFourth ? 1 : 0;
			u.uColorFromIdx.value = targetSlot;
			u.uColorToIdx.value = targetSlot;
			u.uColorFlip.value = 1;
			u.uColorSweepMode.value = this.colorSweepMode;
		} else if (this.colorInitialized && targetSlot !== this.colorToIdx) {
			if (targetSlot === this.colorFromIdx && this.colorFlipProgress < 1) {
				this.colorFromIdx = this.colorToIdx;
				this.colorToIdx = targetSlot;
				this.colorFlipProgress = 1 - this.colorFlipProgress;
			} else {
				this.colorFromIdx = this.colorFlipProgress >= 0.5 ? this.colorToIdx : this.colorFromIdx;
				this.colorToIdx = targetSlot;
				this.colorFlipProgress = 0;
				this.colorSweepMode = inFirstFourth ? 1 : 0;
				u.uColorSweepMode.value = this.colorSweepMode;
			}
			u.uColorFromIdx.value = this.colorFromIdx;
			u.uColorToIdx.value = this.colorToIdx;
			u.uColorFlip.value = this.colorFlipProgress;
		}

		this.handClear = THREE.MathUtils.clamp(handClear, 0, 1);
		u.uTargetY.value = target.y;
		u.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);

		u.uRadius.value = radius;
		u.uColsAround.value = colsAround;
		u.uScaleToGrid.value = scaleToGrid;
		// The rows on screen, centred on the one the camera looks at.
		const forwardXZ = Math.max(1e-4, Math.hypot(this.camForward.x, this.camForward.z));
		const centerY = camera.position.y + (this.camForward.y / forwardXZ) * (Math.hypot(ox, oz) + radius);
		u.uRowBase.value = Math.floor(centerY * scaleToGrid) - CELL_ROWS / 2;
		this.cellTarget.viewport.set(0, 0, colsAround, CELL_ROWS);
	}

	/** Works out every dot for this frame. Call after syncCamera, before drawing the scene. */
	renderCells(renderer: THREE.WebGLRenderer): void {
		if (!this.mesh.visible) return;
		const target = renderer.getRenderTarget();
		renderer.setRenderTarget(this.cellTarget);
		renderer.render(this.cellScene, this.cellCamera);
		renderer.setRenderTarget(target);
	}

	dispose(): void {
		this.mesh.geometry.dispose();
		this.material.dispose();
		this.cellMaterial.dispose();
		this.cellTarget.dispose();
	}
}

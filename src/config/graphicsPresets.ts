export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsPreset {
  quality: GraphicsQuality;
  label: string;
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  antialias: boolean;
  /** Dust-mote atmosphere particles around the player (0 = off). */
  atmosphereParticles: number;
  /** Image-based ambient light strength (RoomEnvironment PMREM); 0 = off. */
  environmentIntensity: number;
  /** CSS vignette overlay opacity for a subtle color-grade finish; 0 = off. */
  vignetteOpacity: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPreset> = {
  low: {
    quality: 'low',
    label: 'Low',
    pixelRatioCap: 1.0,
    shadowMapSize: 512,
    shadowsEnabled: false,
    antialias: false,
    atmosphereParticles: 0,
    environmentIntensity: 0,
    vignetteOpacity: 0,
  },
  medium: {
    quality: 'medium',
    label: 'Med',
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    antialias: true,
    atmosphereParticles: 350,
    environmentIntensity: 0.22,
    vignetteOpacity: 0.16,
  },
  high: {
    quality: 'high',
    label: 'High',
    pixelRatioCap: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    antialias: true,
    atmosphereParticles: 700,
    environmentIntensity: 0.32,
    vignetteOpacity: 0.2,
  },
};

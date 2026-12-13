import type { FarmProfile, FarmerProfile } from '../../src/api/profiles'

export const profileTimestamps = { created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:01Z' }

export const sampleFarmer: FarmerProfile = {
  ...profileTimestamps, full_name: 'Demo Farmer', phone: null, state: 'Bihar', district: 'Patna',
  years_farming: 8, preferred_language: 'en',
}

export const sampleFarm: FarmProfile = {
  ...profileTimestamps,
  farm_name: 'Demo Greenfield Farm', area: 2, area_unit: 'acre', area_hectares: 0.80937128448,
  coordinates: { latitude: 25.59, longitude: 85.13 }, state: 'Bihar', district: 'Patna', locality: 'Demo Village',
  soil_type: 'alluvial', soil_measurements: { nitrogen_mg_kg: null, phosphorus_mg_kg: null, potassium_mg_kg: null, ph: null },
  irrigation_method: 'drip', current_crops: ['Rice', 'Pulses'], growing_season: 'kharif',
}

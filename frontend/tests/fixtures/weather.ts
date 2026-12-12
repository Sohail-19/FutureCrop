import type { Coordinates, LocationSearch, WeatherForecast } from '../../src/api/weather'

// Synthetic fixtures for frontend tests. Live weather capture uses the local backend and real provider data.
const provider = {
  name: 'Open-Meteo', url: 'https://open-meteo.com/', license: 'CC BY 4.0',
  license_url: 'https://creativecommons.org/licenses/by/4.0/', changes: 'Selected and normalized by FutureCrop.',
} as const

export const exampleLocations: LocationSearch = {
  attribution: { ...provider, data_source: 'GeoNames', data_source_url: 'https://www.geonames.org/' },
  results: [
    { id: 101, name: 'Example Town', latitude: 25.59, longitude: 85.13, admin1: 'Bihar', admin2: 'Example District',
      admin3: null, admin4: null, country: 'India', country_code: 'IN', timezone: 'Asia/Kolkata' },
    { id: 102, name: 'Example Town', latitude: 26.81, longitude: 82.72, admin1: 'Uttar Pradesh', admin2: 'Second District',
      admin3: null, admin4: null, country: 'India', country_code: 'IN', timezone: 'Asia/Kolkata' },
  ],
}

export function forecastFixture(coordinates: Coordinates, temperature: number | null = 31): WeatherForecast {
  const start = Date.UTC(2026, 6, 16, 11, 30)
  const base = {
    time: '2026-07-16T11:45:00Z', temperature_c: temperature, relative_humidity_percent: 64, precipitation_mm: 0,
    weather_code: 2, wind_speed_kmh: 12, wind_direction_degrees: 225, wind_gusts_kmh: null,
  }
  const hourly = Array.from({ length: 48 }, (_, index) => ({
    ...base, time: new Date(start + index * 3_600_000).toISOString(), precipitation_probability_percent: index ? 70 : 0,
    soil_temperature_0cm_c: null, soil_moisture_0_to_1cm_m3_m3: null, reference_et0_mm: null,
  }))
  const daily = Array.from({ length: 7 }, (_, index) => ({
    date: `2026-07-${16 + index}`, temperature_min_c: 22, temperature_max_c: 32, precipitation_total_mm: 4.8,
    precipitation_probability_max_percent: 80, wind_speed_max_kmh: 20, wind_gusts_max_kmh: null,
    wind_direction_dominant_degrees: 270, weather_code: 61, sunrise: null, sunset: null, reference_et0_mm: null,
  }))
  return {
    requested_coordinates: coordinates, grid_coordinates: null, timezone: 'Asia/Kolkata', daily_utc_offset_seconds: 19_800,
    provider, retrieved_at: '2026-07-16T11:46:11Z', model_updated_at: null,
    validity: { hourly_start: hourly[0].time, hourly_end: hourly[47].time,
      daily_start: '2026-07-16T00:00:00+05:30', daily_end: '2026-07-23T00:00:00+05:30' },
    cache: { hit: true, age_seconds: 32, ttl_seconds: 600, expires_at: '2026-07-16T11:56:11Z' },
    current: { ...base, interval_seconds: 900, apparent_temperature_c: null, is_day: true }, hourly, daily,
  }
}

export function weatherDashboardFixture(coordinates: Coordinates): WeatherForecast {
  const forecast = forecastFixture(coordinates)
  forecast.current.is_day = false
  forecast.grid_coordinates = { latitude: 25.5, longitude: 85 }
  forecast.hourly.forEach((hour, index) => {
    hour.temperature_c = index === 4 ? null : 27 + (index % 12) / 2
    hour.apparent_temperature_c = 32 - (index % 10) / 2
    hour.precipitation_mm = index % 3 === 0 ? 0.4 : 0
    hour.wind_gusts_kmh = 19 + (index % 5)
    hour.soil_temperature_0cm_c = 25.2 + index / 10
    hour.soil_moisture_0_to_1cm_m3_m3 = 0.312
    hour.reference_et0_mm = index === 0 ? 0.038 : 0.19
  })
  forecast.daily.forEach((day, index) => {
    day.precipitation_total_mm = index
    day.reference_et0_mm = 2.7 + index / 10
    day.sunrise = day.date + 'T05:15:00+05:30'
    day.sunset = day.date + 'T18:45:00+05:30'
  })
  return forecast
}

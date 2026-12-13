import { vi } from 'vitest'

// Test coordinates and responses are used only with mocked browser APIs.
export const deviceCoordinates = { latitude: 25.594145, longitude: 85.137618 }
export const reverseLocationFixture = {
  latitude: 25.59415, longitude: 85.13762,
  lookupSource: 'coordinates', countryCode: 'IN',
  locality: 'Fixture village', city: 'Fixture city', principalSubdivision: 'Bihar',
  localityInfo: { administrative: [
    { name: 'Fixture city', adminLevel: 5 },
    { name: 'Fixture district', description: 'district of Bihar in India', adminLevel: 5 },
    { name: 'Fixture block', adminLevel: 6 },
  ] },
}

export function mockDeviceCoordinates() {
  const locate = vi.fn((success: PositionCallback) => success({ coords: deviceCoordinates } as GeolocationPosition))
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { geolocation: { getCurrentPosition: locate } }))
  return locate
}

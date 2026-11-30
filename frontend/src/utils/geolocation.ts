/**
 * Scene-location capture for ZeroHand.
 *
 * Uses the browser Geolocation API first. A best-effort, keyless reverse
 * geocode adds a human-readable label; the raw latitude/longitude and accuracy
 * are always kept so the clinical record remains useful when reverse geocoding
 * is offline or blocked.
 */

export interface GeoFix {
  latitude: number
  longitude: number
  accuracy: number | null
  label: string | null
  capturedAt: string
}

function describeGeolocationError(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return 'Location permission denied. Enable location access in your browser.'
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return 'Location unavailable. Check device GPS or network positioning.'
  }
  if (error.code === error.TIMEOUT) {
    return 'Location timed out. Try again with a clearer signal.'
  }
  return error.message || 'Unable to read current location.'
}

async function reverseGeocode(latitude: number, longitude: number): Promise<string | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 4000)
  try {
    const url =
      'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&addressdetails=1' +
      `&lat=${encodeURIComponent(String(latitude))}&lon=${encodeURIComponent(String(longitude))}`
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
    if (!response.ok) return null
    const data = (await response.json()) as { display_name?: string; address?: Record<string, string> }
    const address = data.address ?? {}
    const locality = address.suburb ?? address.neighbourhood ?? address.city ?? address.town ?? address.village
    const road = address.road ?? address.residential ?? ''
    const label = [road, locality].filter(Boolean).join(', ')
    return (label || data.display_name || '').slice(0, 120) || null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function requestGeoFix(withLabel = true): Promise<GeoFix> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('Geolocation is not available in this browser.')
  }

  return new Promise<GeoFix>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const fix: GeoFix = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          label: withLabel ? await reverseGeocode(position.coords.latitude, position.coords.longitude) : null,
          capturedAt: new Date().toISOString(),
        }
        resolve(fix)
      },
      (error) => reject(new Error(describeGeolocationError(error))),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )
  })
}

export function formatGeoFix(fix: GeoFix | null): string | null {
  if (!fix) return null
  const coordinates = `${fix.latitude.toFixed(5)}, ${fix.longitude.toFixed(5)}`
  const accuracy = fix.accuracy !== null ? ` ±${Math.round(fix.accuracy)}m` : ''
  return fix.label ? `${fix.label} · ${coordinates}${accuracy}` : `${coordinates}${accuracy}`
}

export function mapsUrl(fix: GeoFix | null): string {
  if (!fix) return '#'
  return `https://www.google.com/maps/search/?api=1&query=${fix.latitude},${fix.longitude}`
}

import { useEffect, useState } from 'react'

export function useProfilePhoto(staffName: string) {
  const key = `pos_v2_profile_photo:${staffName}`
  const [photo, setPhoto] = useState(() => localStorage.getItem(key))
  useEffect(() => {
    const update = () => setPhoto(localStorage.getItem(key))
    update()
    window.addEventListener('pos:profile-photo', update)
    window.addEventListener('storage', update)
    return () => { window.removeEventListener('pos:profile-photo', update); window.removeEventListener('storage', update) }
  }, [key])
  return [photo, (value: string) => { localStorage.setItem(key, value); window.dispatchEvent(new Event('pos:profile-photo')) }] as const
}

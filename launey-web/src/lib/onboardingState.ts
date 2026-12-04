import { APP_VERSION } from '../config/buildInfo'

const ADD_LINK_ONBOARDING_VERSION_KEY = 'launey.onboarding.add-link.seen-version'

function getStorage() {
  return typeof window === 'undefined' ? undefined : window.localStorage
}

export function shouldShowAddLinkOnboarding() {
  return getStorage()?.getItem(ADD_LINK_ONBOARDING_VERSION_KEY) !== APP_VERSION
}

export function markAddLinkOnboardingSeen() {
  getStorage()?.setItem(ADD_LINK_ONBOARDING_VERSION_KEY, APP_VERSION)
}

/** Development-only control: does not touch shortcuts, artwork, or icon caches. */

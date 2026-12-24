/** PostHog web analytics. The key is public: it can only send events, and every page prints it. */
export interface WebAnalytics {
  key: string;
  host: string;
}

/** Undefined without a key, and then no page carries an analytics script. */
export function analyticsFromEnv(env: Record<string, string | undefined>): WebAnalytics | undefined {
  const key = env.POSTHOG_WEB_KEY?.trim();
  if (!key) return undefined;
  return { key, host: env.POSTHOG_WEB_HOST?.trim() || "https://us.i.posthog.com" };
}

/** The loader, copied as it is from https://posthog.com/docs/libraries/js (2026-12-23). It fetches array.js from the host's asset domain. */
const LOADER =
  '!function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],Object.defineProperty(u,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e}}),Object.defineProperty(u.people,"toString",{configurable:!0,enumerable:!0,writable:!0,value:function(){return u.toString(1)+".people (stub)"}}),o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagResult isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);';

/** A value as a script literal that cannot close its script element. */
const literal = (value: string): string => JSON.stringify(value).replace(/</g, "\\u003c");

/**
 * The inline script for the head of a page. `cookieless_mode` stores nothing in the browser and turns surveys off, and the PostHog
 * project must have cookieless tracking switched on too, or it drops these events. `capture_pageview: true` is one view per page
 * load: the default since 2025 also counts each URL change, and /map changes its URL on every filter.
 * The text of a map search (`q`, or `%71`, the same letter encoded) goes only to our own `search_log`, so `before_send` takes it out of
 * every URL and link. It reads the decoded strings: in the JSON text a backslash is two characters. No page uses
 * a feature flag, and the request for them is billed and carries the first URL past `before_send`, so it is off.
 */
export function analyticsJs({ key, host }: WebAnalytics): string {
  return `${LOADER}
posthog.init(${literal(key)}, {
  api_host: ${literal(host)},
  defaults: "2026-08-30",
  cookieless_mode: "always",
  person_profiles: "never",
  autocapture: true,
  capture_pageview: true,
  disable_session_recording: true,
  advanced_disable_feature_flags: true,
  before_send: function (event) {
    if (event) event.properties = JSON.parse(JSON.stringify(event.properties), function (key, value) {
      return typeof value === "string" ? value.replace(/([?&](?:q|%71)=)[^&#"]*/g, "$1") : value;
    });
    return event;
  },
});`;
}

export const CONTROL_DOMAINS = new Set([
  'light',
  'switch',
  'fan',
  'input_boolean',
  'lock',
  'cover',
]);

const CONFIG_SWITCH_REGEX =
  /(?:_crossfade|_loudness|_tv_autoplay|_ungroup_on_autoplay|_legacy_ir_remote|_led_indicators|_beep|_eco_mode|_motion_sense|_return_to_auto|_whoosh|_dim_to_warm|_auto_comfort_heat_assist|_child_lock|_display|_smart_away|_standby|_rain_delay|_schedule)$/i;

const LIGHT_SWITCH_REGEX = /(?:_light|_lights|_lamp|_lamps)$/i;

export function isConfigSwitch(entity) {
  return entity.domain === 'switch' && CONFIG_SWITCH_REGEX.test(entity.entity_id);
}

export function isPrimaryControl(entity) {
  if (
    entity.domain === 'light'
    || entity.domain === 'fan'
    || entity.domain === 'lock'
    || entity.domain === 'cover'
  ) {
    return true;
  }
  return (
    entity.domain === 'switch'
    && !isConfigSwitch(entity)
    && LIGHT_SWITCH_REGEX.test(entity.entity_id)
  );
}

export function isActiveControl(entity) {
  return (
    !isConfigSwitch(entity)
    && (entity.state === 'on' || entity.state === 'open' || entity.state === 'unlocked')
  );
}

export function supportsBrightness(entity) {
  const modes = entity.attributes?.supported_color_modes;
  if (Array.isArray(modes)) {
    return modes.some((m) => m !== 'onoff');
  }
  return entity.attributes?.brightness !== undefined;
}

export function compareByName(a, b) {
  const nameA = a.friendly_name || a.entity_id;
  const nameB = b.friendly_name || b.entity_id;
  return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
}

export function matchesSearch(entity, filterText) {
  if (!filterText) {
    return true;
  }
  return (
    (entity.friendly_name || '').toLowerCase().includes(filterText)
    || entity.entity_id.toLowerCase().includes(filterText)
  );
}

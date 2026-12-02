import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_THEME,
  isThemePreference,
  resolveTheme,
  THEME_BACKGROUND
} from './appearance.ts'

test('外观偏好只接受三档取值', () => {
  assert.equal(isThemePreference('system'), true)
  assert.equal(isThemePreference('light'), true)
  assert.equal(isThemePreference('dark'), true)
  assert.equal(isThemePreference('auto'), false)
  assert.equal(isThemePreference(undefined), false)
  assert.equal(DEFAULT_THEME, 'system')
})

test('跟随系统时按系统明暗换算，显式选择优先', () => {
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  // 系统是深色但用户选了浅色：以用户为准
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(resolveTheme('dark', false), 'dark')
})

test('窗口底色覆盖两种主题，且都为合法色值', () => {
  for (const value of Object.values(THEME_BACKGROUND)) {
    assert.match(value, /^#[0-9a-fA-F]{6}$/)
  }
})

"""Reach existing controls through the same native disclosures as a user."""


def open_navigation(page, locator):
    control = page.locator(locator) if isinstance(locator, str) else locator
    group = control.locator('xpath=ancestor::*[@data-nav-group][1]')
    if group.count():
        toggle = group.locator(':scope > [data-nav-toggle]')
        if toggle.get_attribute('aria-expanded') != 'true':
            toggle.click()
    return control

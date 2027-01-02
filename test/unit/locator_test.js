import { expect } from 'chai'
import { DOMParser } from '@xmldom/xmldom'
import xpath from 'xpath'

import Locator from '../../lib/locator.js'

let doc
const xml = `<body>
  <span>Hey boy</span>
  <p>
    <span></span>
    <div></div>
    <div id="user" data-element="name">davert</div>
  </p>
  <div class="form-wrapper" id="buttons-wrapper">
  <fieldset id="fieldset-buttons">
    <table>
      <tr>
        <td>List</td>
        <td>Edit</td>
        <td>Delete</td>
      </tr>
      <tr>
        <td>Show</td>
        <td>Also Edit</td>
        <td>Also Delete</td>
      </tr>
    </table>
    <div id="submit-wrapper" class="form-wrapper">
      <div id="submit-label" class="form-label"> </div>
      <div id="submit-element" class="form-element">
        <button name="submit" id="submit" type="submit" tabindex="3">Sign In</button>
      </div>
    </div>
    <div id="remember-wrapper" class="form-wrapper">
      <div class="form-label" id="remember-label"> </div>
      <div id="remember-element" class="form-element">
        <input type="hidden" name="session" value="1" />
        <input type="hidden" name="remember" value="please_do" />
        <input type="hidden" name="agree" value="no" />
        <input type="checkbox" data-value="yes" id="remember" value="1" tabindex="4" />
        <label for="remember" class="optional">Remember Me</label>
      </div>
    </div>
    <div class="form-field">
      <input name="name0" label="Выберите услугу" type="text" value=""/>
    </div>
    <div class="form-field">
      <input name="name1" label="Выберите услугу" type="text" value=""/>
    </div>
  </fieldset>
  <label class="n-1">Hello<a href="#">Please click</a></label>
  <label class="n1">Hello no hyphen<a href="#">Please click</a></label>
  </div>
  <input type="hidden" name="return_url" value="" id="return_url" />

  <ul class="css-ewdv3l">
    <li class="ps-menuitem-root css-dq4uaz">
        <a
            aria-current="page"
            class="ps-menu-button active"
            data-testid="ps-menu-button-test-id"
            tabindex="0"
            title="aaa"
            href="/"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon home lg outline"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span></a
        >
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="Dashboard"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i
                    aria-hidden="true"
                    class="icon tachometer alternate"
                ></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon books"></i></span
            ><span class="ps-menu-label css-12w9als">Authoring</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon ballot check"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon book reader"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon school"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon user"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon cog"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon tablet alternate"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
    <li class="ps-menuitem-root ps-submenu-root css-x7nyah">
        <a
            class="ps-menu-button"
            data-testid="ps-menu-button-test-id"
            title="aaa"
            tabindex="0"
            ><span class="ps-menu-icon css-2wa2k3"
                ><i aria-hidden="true" class="icon tools"></i></span
            ><span class="ps-menu-label css-12w9als">aaa</span
            ><span class="ps-submenu-expand-icon css-1cuxlhl"
                ><span class="css-honxw6"></span></span
        ></a>
    </li>
  </ul>

</body>`

describe('Locator', () => {
  beforeEach(() => {
    doc = new DOMParser().parseFromString(xml, 'text/xml')
  })

  describe('constructor', () => {
    describe('with string argument', () => {
      it('should create css locator', () => {
        const l = new Locator('#foo')
        expect(l.type).to.equal('css')
        expect(l.value).to.equal('#foo')
        expect(l.toString()).to.equal('#foo')
      })

      it('should create xpath locator', () => {
        const l = new Locator('//foo[@bar="baz"]/*')
        expect(l.type).to.equal('xpath')
        expect(l.value).to.equal('//foo[@bar="baz"]/*')
        expect(l.toString()).to.equal('//foo[@bar="baz"]/*')
      })

      it('should create fuzzy locator', () => {
        const l = new Locator('foo')
        expect(l.type).to.equal('fuzzy')
        expect(l.value).to.equal('foo')
        expect(l.toString()).to.equal('foo')
      })

      it('should create custom locator', () => {
        const l = new Locator({ custom: 'foo' })
        expect(l.type).to.equal('custom')
        expect(l.value).to.equal('foo')
        expect(l.toString()).to.equal('{custom: foo}')
      })

      it('should create shadow locator', () => {
        const l = new Locator({ shadow: ['my-app', 'recipe-hello-binding', 'ui-input', 'input.input'] })
        expect(l.type).to.equal('shadow')
        expect(l.value).to.deep.equal(['my-app', 'recipe-hello-binding', 'ui-input', 'input.input'])
        expect(l.toString()).to.equal('{shadow: my-app,recipe-hello-binding,ui-input,input.input}')
      })

      it('should create described custom default type locator', () => {
        const l = new Locator('foo', 'defaultLocator')
        expect(l.type).to.equal('defaultLocator')
        expect(l.value).to.equal('foo')
        expect(l.toString()).to.equal('foo')
      })

      it('should create playwright locator - data-testid', () => {
        const l = new Locator({ pw: '[data-testid="directions"]' })
        expect(l.type).to.equal('pw')
        expect(l.value).to.equal('[data-testid="directions"]')
        expect(l.toString()).to.equal('{pw: [data-testid="directions"]}')
      })

      it('should print all fields of a role locator', () => {
        const l = new Locator({ role: 'button', name: 'Save', exact: true })
        expect(l.type).to.equal('role')
        expect(l.value).to.equal('button')
        expect(l.toString()).to.equal('{role: button, name: Save, exact: true}')
      })
    })

    describe('with object argument', () => {
      it('should create id locator', () => {
        const l = new Locator({ id: 'foo' })
        expect(l.type).to.equal('id')
        expect(l.value).to.equal('foo')
        expect(l.toString()).to.equal('{id: foo}')
      })

      it('should create described custom locator', () => {
        const l = new Locator({ customLocator: '=foo' })
        expect(l.type).to.equal('customLocator')
        expect(l.value).to.equal('=foo')
        expect(l.toString()).to.equal('{customLocator: =foo}')
      })
    })

    describe('with Locator object argument', () => {
      it('should create id locator', () => {
        const l = new Locator(new Locator({ id: 'foo' }))
        expect(l).to.eql(new Locator({ id: 'foo' }))
        expect(l.type).to.equal('id')
        expect(l.value).to.equal('foo')
        expect(l.toString()).to.equal('{id: foo}')
      })
    })

    describe('JSON string parsing', () => {
      it('should parse JSON string to css locator', () => {
        const jsonStr = '{"css": "#button"}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('css')
        expect(l.value).to.equal('#button')
      })

      it('should parse JSON string to xpath locator', () => {
        const jsonStr = '{"xpath": "//div[@class=\\"test\\"]"}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('xpath')
        expect(l.value).to.equal('//div[@class="test"]')
      })

      it('should parse JSON string to id locator', () => {
        const jsonStr = '{"id": "my-element"}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('id')
        expect(l.value).to.equal('my-element')
      })

      it('should parse JSON string to custom locator', () => {
        const jsonStr = '{"byRole": "button"}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('byRole')
        expect(l.value).to.equal('button')
      })

      it('should handle whitespace around JSON string', () => {
        const jsonStr = '  { "css": ".test" }  '
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('css')
        expect(l.value).to.equal('.test')
      })

      it('should reject invalid JSON and treat as string', () => {
        const l = new Locator('{ invalid json')
        expect(l.type).to.equal('fuzzy')
        expect(l.value).to.equal('{ invalid json')
      })

      it('should handle aria-style locators with multiple properties', () => {
        const jsonStr = '{"role": "button", "text": "Save"}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('role')
        expect(l.value).to.equal('button')
        expect(l.strict).to.equal(true)
      })

      it('should ignore non-object JSON', () => {
        const jsonStr = '"just a string"'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('fuzzy')
        expect(l.value).to.equal('"just a string"')
      })

      it('should work with array values for certain locators', () => {
        const jsonStr = '{"shadow": ["app", "component", "button"]}'
        const l = new Locator(jsonStr)
        expect(l.type).to.equal('shadow')
        expect(l.value).to.eql(['app', 'component', 'button'])
      })

      it('should mark parsed locators as strict', () => {
        const jsonStr = '{"css": "#test"}'
        const l = new Locator(jsonStr)
        expect(l.strict).to.equal(true)
      })

      it('should demonstrate equivalence between object and JSON string locators', () => {
        const objectLocator = new Locator({ css: '#main-button' })
        const jsonLocator = new Locator('{"css": "#main-button"}')

        expect(objectLocator.type).to.equal(jsonLocator.type)
        expect(objectLocator.value).to.equal(jsonLocator.value)
        expect(objectLocator.strict).to.equal(jsonLocator.strict)
      })

      it('should work with complex xpath in JSON', () => {
        const jsonStr = '{"xpath": "//div[contains(@class, \\"container\\")]//button"}'
        const l = new Locator(jsonStr)

        expect(l.type).to.equal('xpath')
        expect(l.value).to.equal('//div[contains(@class, "container")]//button')
        expect(l.simplify()).to.equal('//div[contains(@class, "container")]//button')
      })
    })
  })

  it('should transform CSS to xpath', () => {
    const l = new Locator('p > #user', 'css')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1)
    expect(nodes[0].firstChild.data).to.eql('davert')
  })

  it('should transform CSS having has pseudo to xpath', () => {
    const l = new Locator('#submit-element:has(button)', 'css')
    const convertedXpath = l.toXPath()
    const nodes = xpath.select(l.toXPath(), doc)
    expect(convertedXpath).to.equal(".//*[(./@id = 'submit-element' and .//button)]")
    expect(nodes).to.have.length(1)
    expect(nodes[0].firstChild.data.trim()).to.eql('')
  })

  it('should build locator to match element by attr', () => {
    const l = Locator.build('input').withAttr({ 'data-value': 'yes' })
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1)
  })

  it('should build locator to match element by class', () => {
    const l = Locator.build('div').withClassAttr('form-')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(9)
  })

  it('withClass: single class (word-exact)', () => {
    const l = Locator.build('a').withClass('ps-menu-button')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(10, l.toXPath())
  })

  it('withClass: variadic ANDs class conditions', () => {
    const l = Locator.build('a').withClass('ps-menu-button', 'active')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('withClass: word-exact (does not match partial class)', () => {
    const l = Locator.build('div').withClass('form-')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(0, l.toXPath())
  })

  it('withoutClass: excludes elements carrying the class', () => {
    const l = Locator.build('a').withClass('ps-menu-button').withoutClass('active')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(9, l.toXPath())
  })

  it('withoutText: excludes elements containing text', () => {
    const l = Locator.build('span').withoutText('Hey')
    const nodes = xpath.select(l.toXPath(), doc)
    const matchesHey = nodes.find(n => n.firstChild && n.firstChild.data === 'Hey boy')
    expect(matchesHey).to.be.undefined
  })

  it('withoutAttr: excludes matching attribute value', () => {
    const l = Locator.build('input').withoutAttr({ type: 'hidden' })
    const nodes = xpath.select(l.toXPath(), doc)
    nodes.forEach(n => expect(n.getAttribute('type')).to.not.equal('hidden'))
  })

  it('withoutDescendant: excludes elements with a descendant match', () => {
    const l = Locator.build('a').withClass('ps-menu-button').withoutDescendant('.ps-submenu-expand-icon')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('withoutChild: excludes elements with a direct child match', () => {
    const l = Locator.build('p').withoutChild('span')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(0, l.toXPath())
  })

  it('and: appends raw xpath predicate', () => {
    const l = Locator.build('input').and('@type="checkbox"')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('andNot: wraps raw xpath predicate in not()', () => {
    const l = Locator.build('a').withClass('ps-menu-button').andNot('.//span[contains(@class, "ps-submenu-expand-icon")]')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  describe('combined filters', () => {
    it('withClass + withoutClass: active vs inactive menu buttons', () => {
      const l = Locator.build('a').withClass('ps-menu-button').withoutClass('active')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(9, l.toXPath())
    })

    it('withClass + withAttr + withDescendant: dashboard menu with expand icon', () => {
      const l = Locator.build('a')
        .withClass('ps-menu-button')
        .withAttr({ title: 'Dashboard' })
        .withDescendant('.ps-submenu-expand-icon')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })

    it('withClass + withoutDescendant: single active menu without expand icon (user red-btn pattern)', () => {
      const l = Locator.build('a').withClass('ps-menu-button', 'active').withoutDescendant('.ps-submenu-expand-icon')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })

    it('withText + withoutText: td with Edit but not Also Edit', () => {
      const l = Locator.build('td').withText('Edit').withoutText('Also')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
      expect(nodes[0].firstChild.data).to.eql('Edit')
    })

    it('withClass + withDescendant(locate(...).withTextEquals(...)): Authoring menu item', () => {
      const l = Locator.build('a')
        .withClass('ps-menu-button')
        .withDescendant(Locator.build('span').withTextEquals('Authoring'))
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })

    it('withClass + withDescendant(nested withClass) + withoutDescendant', () => {
      // active home menu, reached via its icon
      const l = Locator.build('a')
        .withClass('ps-menu-button', 'active')
        .withDescendant(Locator.build('i').withClass('icon', 'home'))
        .withoutDescendant('.ps-submenu-expand-icon')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })

    it('or: union of two distinct filtered locators', () => {
      const active = Locator.build('a').withClass('ps-menu-button', 'active')
      const dashboard = Locator.build('a').withAttr({ title: 'Dashboard' })
      const l = active.or(dashboard)
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(2, l.toXPath())
    })

    it('or + withText: filter applies to both locators of the union', () => {
      const l = Locator.build('td').or('button').withText('Sign In')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
      expect(nodes[0].getAttribute('id')).to.eql('submit')
    })

    it('or + find: searches inside both locators of the union', () => {
      const l = Locator.build('#submit-element').or('#remember-element').find('button')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
      expect(nodes[0].getAttribute('id')).to.eql('submit')
    })

    const ids = l => xpath.select(l.toXPath(), doc).map(node => node.getAttribute('id') || node.nodeName)

    it('filters apply to each selector of a group', () => {
      expect(ids(Locator.build('td, button').withText('Sign In'))).to.eql(['submit'])
      expect(ids(Locator.build('td:nth-child(1), button').withText('Sign In'))).to.eql(['submit'])
      expect(ids(Locator.build('//td | //button').withText('Sign In'))).to.eql(['submit'])
      expect(ids(Locator.build('//td | //button').inside('#submit-element'))).to.eql(['submit'])
    })

    it('find: accepts a group of selectors', () => {
      const wrapper = Locator.build('#submit-element, #remember-element')
      expect(ids(wrapper.find('button, label'))).to.eql(['submit', 'label'])
      expect(ids(wrapper.find('//button | //label'))).to.eql(['submit', 'label'])
      expect(ids(wrapper.find(Locator.build('button').or('label')))).to.eql(['submit', 'label'])
      expect(ids(wrapper.find('button, label').withText('Remember'))).to.eql(['label'])
    })

    it('withChild, withDescendant, inside, before and after: accept a group of selectors', () => {
      const element = Locator.build('.form-element')
      expect(ids(element.withChild('button, select'))).to.eql(['submit-element'])
      expect(ids(element.withoutChild('button, select'))).to.eql(['remember-element'])
      expect(ids(Locator.build('fieldset > div').withDescendant('button, label'))).to.eql(['submit-wrapper', 'remember-wrapper'])
      expect(ids(Locator.build('fieldset > .form-wrapper').withoutDescendant('button:nth-child(1), select'))).to.eql(['remember-wrapper'])
      expect(ids(Locator.build('button').inside('table, #submit-element'))).to.eql(['submit'])
      expect(ids(Locator.build('.form-label').before('table, #submit-element'))).to.eql(['submit-label'])
      expect(ids(element.after('table, #submit-label'))).to.eql(['submit-element'])
    })

    describe('inside, before and after: a selector with several steps', () => {
      const page = new DOMParser().parseFromString(
        `<body>
          <div id="page">
            <div class="dialog" title="a/b"><p><button id="in-dialog"/></p></div>
            <button id="in-page"/>
          </div>
          <ul><li/><li id="in-ul"/></ul>
          <ol><li/><li id="in-ol"/></ol>
        </body>`,
        'text/xml',
      )
      const found = l => xpath.select(l.toXPath(), page).map(node => node.getAttribute('id'))
      const button = Locator.build('button')

      it('inside: finds only elements in the last one', () => {
        expect(found(button.inside('#page .dialog'))).to.eql(['in-dialog'])
        expect(found(button.inside('body > #page > .dialog p'))).to.eql(['in-dialog'])
        expect(found(button.inside('body > .dialog'))).to.eql([])
        expect(found(button.inside('//div[@title="a/b"]/p'))).to.eql(['in-dialog'])
      })

      it('inside: accepts a group and a nested locator', () => {
        expect(found(button.inside('ul li, #page .dialog'))).to.eql(['in-dialog'])
        expect(found(button.inside(Locator.build('#page').find('.dialog')))).to.eql(['in-dialog'])
      })

      it('before and after: find only siblings of the last one', () => {
        expect(found(button.after('#page .dialog'))).to.eql(['in-page'])
        expect(found(button.after('body p'))).to.eql([])
        expect(found(Locator.build('li').after('ul > li'))).to.eql(['in-ul'])
        expect(found(Locator.build('div').before('#page > button'))).to.eql([null])
      })

      it('does not change selectors with a position, `+`, `~` or another axis', () => {
        const condition = locator => button.inside(locator).toXPath()
        expect(condition('ul li:first-child')).to.eql('//button[ancestor::ul//li[count(preceding-sibling::*) = 0]]')
        expect(condition('//ul/li[2]')).to.eql('//button[ancestor::ul/li[2]]')
        expect(condition('ul ~ ol')).to.eql('//button[ancestor::ul/following-sibling::ol]')
        expect(condition('ul + .a')).to.contain('[ancestor::ul/following-sibling::*[(position() = 1) and')
        expect(condition('//ul/li/..')).to.eql('//button[ancestor::ul/li/..]')
        expect(condition('//form/@action')).to.eql('//button[ancestor::form/@action]')
      })
    })

    it('keeps `|` inside of a text or a predicate', () => {
      expect(Locator.build('//a[text()="a | b"]').withText('b').toXPath()).to.eql(`//a[text()="a | b"][contains(., 'b')]`)
      expect(Locator.build('//tr[td | th]').find('a').toXPath()).to.eql('//tr[td | th]//a')
    })

    it('and: raw predicate combined with DSL filters', () => {
      const l = Locator.build('a').withClass('ps-menu-button').and('@title="Dashboard"')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })

    it('andNot + withClass: class present but no matching descendant', () => {
      const l = Locator.build('li').withClass('ps-submenu-root').andNot('.//span[text()="Authoring"]')
      const nodes = xpath.select(l.toXPath(), doc)
      // 9 submenu-root items total, 1 contains "Authoring" → 8 remain
      expect(nodes).to.have.length(8, l.toXPath())
    })

    it('deep chain: find + withClass + first + find + withText', () => {
      const l = Locator.build('#fieldset-buttons').find('tr').first().find('td').withText('Edit').withoutText('Also')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
      expect(nodes[0].firstChild.data).to.eql('Edit')
    })

    it('withClass + withoutChild: submenu-root li with no child named `i`', () => {
      const l = Locator.build('li').withClass('ps-submenu-root').withoutChild('i')
      const nodes = xpath.select(l.toXPath(), doc)
      // every submenu li has no direct `i` child (i is wrapped in a span) — all 9 match
      expect(nodes).to.have.length(9, l.toXPath())
    })

    it('user button example: multi-class + text + not-descendant (applied to menu fixture)', () => {
      // mirrors:
      //   locate('button').withClass('red-btn', 'btn-lg').withText('Save').withoutDescendant('svg')
      const l = Locator.build('a')
        .withClass('ps-menu-button', 'active')
        .withText('aaa')
        .withoutDescendant('.ps-submenu-expand-icon')
      const nodes = xpath.select(l.toXPath(), doc)
      expect(nodes).to.have.length(1, l.toXPath())
    })
  })

  it('should build locator to match element containing a text', () => {
    const l = Locator.build('span').withText('Hey')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1)
  })

  it('should build locator to match element by exact text', () => {
    const l = Locator.build('span').withTextEquals('Hey boy')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1)
  })

  it('should build locator to match element by position', () => {
    const l = Locator.build('#fieldset-buttons').find('//tr').first().find('td').at(2)
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('Edit')
  })

  it('should build complex locator', () => {
    const l = Locator.build('#fieldset-buttons').find('tr').last().find('td').first()
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('Show')
  })

  it('should select a by label', () => {
    const l = Locator.build('a').withAttr({ href: '#' }).inside(Locator.build('label').withText('Hello'))

    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(2, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('Please click', l.toXPath())
  })

  it('should select child element by name', () => {
    const l = Locator.build('.form-field').withDescendant(Locator.build('//input[@name="name1"]'))
    const nodes = xpath.select(l.toXPath(), doc)

    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('should select element by siblings', () => {
    const l = Locator.build('//table').withChild(Locator.build('tr').withChild('td').withText('Also Edit'))
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('should throw an error when xpath with round brackets is nested', () => {
    expect(() => {
      Locator.build('tr').find('(./td)[@id="id"]')
    }).to.throw('round brackets')
  })

  it('should throw an error when a step follows the round brackets of a nested xpath', () => {
    expect(() => {
      Locator.build('tr').find('(//td | //th)/parent::node()')
    }).to.throw('round brackets')
  })

  it('should find element with class name contains hyphen', () => {
    const l = Locator.build('').find('.n-1').first()
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  it('should throw an error when locator with specific position is nested', () => {
    expect(() => {
      Locator.build('tr').withChild(Locator.build('td').first())
    }).to.throw('round brackets')
  })

  it('should not select element by deep nested siblings', () => {
    const l = Locator.build('//table').withChild('td')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(0, l.toXPath())
  })

  it('should select element by siblings', () => {
    const l = Locator.build('//table').find('td').after(Locator.build('td').withText('Also Edit')).first()

    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('Also Delete', l.toXPath())
  })

  it('should translate locator to string', () => {
    const l = Locator.build('//table').find('td').as('cell')
    expect(l.toString()).to.eql('cell')
  })

  it('should be able to add custom locator strategy', () => {
    Locator.addFilter((selector, locator) => {
      if (selector.data) {
        locator.type = 'css'
        locator.value = `[data-element=${locator.value}]`
      }
    })
    const l = Locator.build({ data: 'name' })
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('davert', l.toXPath())
    Locator.filters = []
  })

  it('should be able to add custom locator strategy', () => {
    Locator.addFilter((providedLocator, locator) => {
      if (typeof providedLocator === 'string') {
        // this is a string
        if (providedLocator[0] === '=') {
          locator.value = `.//*[text()='${providedLocator.substring(1)}']`
          locator.type = 'xpath'
        }
      }
    })
    const l = Locator.build('=Sign In')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.data).to.eql('Sign In', l.toXPath())
    Locator.filters = []
  })

  it('should be able to locate complicated locator', () => {
    const l = Locator.build('.ps-menu-button').withText('Authoring').inside('.ps-submenu-root:nth-child(3)')

    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
    expect(nodes[0].firstChild.nextSibling.firstChild.data).to.eql('Authoring', l.toXPath())
  })

  describe('form state pseudo-classes', () => {
    const form = new DOMParser().parseFromString(
      `<form>
        <button id="save">Save</button>
        <button id="delete" disabled="disabled">Delete</button>
        <select id="country" required="required">
          <optgroup id="europe" disabled="disabled"><option id="france">France</option></optgroup>
          <option id="japan">Japan</option>
        </select>
        <fieldset id="address" disabled="disabled">
          <legend><input id="use-address"/></legend>
          <input id="street" required="required"/>
        </fieldset>
        <a id="link" disabled="disabled">Link</a>
      </form>`,
      'text/xml',
    )

    const selectors = {
      'button:enabled': ['save'],
      ':disabled': ['delete', 'europe', 'france', 'address', 'street'],
      'option:enabled': ['japan'],
      'input:not(:disabled)': ['use-address'],
      ':required': ['country', 'street'],
      ':required:enabled': ['country'],
      '[id=":disabled"]': [],
    }

    for (const [css, expected] of Object.entries(selectors)) {
      it(`should convert ${css}`, () => {
        const l = Locator.build('form').find(css)
        const nodes = xpath.select(l.toXPath(), form)
        expect(nodes.map(node => node.getAttribute('id'))).to.eql(expected, l.toXPath())
      })
    }
  })

  describe('nth-child formulas', () => {
    const list = new DOMParser().parseFromString(`<ul>${[1, 2, 3, 4, 5, 6, 7].map(i => `<li class="item">${i}</li>`).join('')}</ul>`, 'text/xml')

    const formulas = {
      'li:nth-child(odd)': '1357',
      'li:nth-child(even)': '246',
      'li:nth-child(2n)': '246',
      'li:nth-child(2n+1)': '1357',
      'li:nth-child( 3n + 2 )': '25',
      'li:nth-child(3n-1)': '25',
      'li:nth-child(n)': '1234567',
      'li:nth-child(n+5)': '567',
      'li:nth-child(-n+3)': '123',
      'li:nth-child(-2n+5)': '135',
      'li:nth-child(0n+4)': '4',
      'li:nth-child(4)': '4',
      'li:nth-last-child(odd)': '1357',
      'li:nth-last-child(-n+2)': '67',
      'li:not(:nth-child(odd))': '246',
      '.item:nth-child(odd):nth-child(n+4)': '57',
    }

    for (const [css, expected] of Object.entries(formulas)) {
      it(`should convert ${css}`, () => {
        const l = Locator.build('ul').find(css)
        const nodes = xpath.select(l.toXPath(), list)
        expect(nodes.map(node => node.textContent).join('')).to.eql(expected, l.toXPath())
      })
    }
  })

  describe('child pseudo-classes', () => {
    const page = new DOMParser().parseFromString('<div><h2>1</h2><p>2</p><p>3</p><ul><li>4</li><li>5</li><li>6</li></ul><p>7</p></div>', 'text/xml')

    const selectors = {
      'p:not(:first-child)': '237',
      'p:not(:last-child)': '23',
      'p:not(:only-child)': '237',
      'li + li:last-child': '6',
      'li + li:first-child': '',
      'h2 ~ p:last-child': '7',
      'h2 ~ :first-child': '',
      'li:first-child': '4',
    }

    for (const [css, expected] of Object.entries(selectors)) {
      it(`should convert ${css}`, () => {
        const l = Locator.build('div').find(css)
        const nodes = xpath.select(l.toXPath(), page)
        expect(nodes.map(node => node.textContent).join('')).to.eql(expected, l.toXPath())
      })
    }
  })

  it('should find element with last of type with text', () => {
    const l = Locator.build('.p-confirm-popup:last-of-type button').withText('delete')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(0, l.toXPath())
  })

  it('should find element with last of type without text', () => {
    const l = Locator.build('.p-confirm-popup:last-of-type button')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(0, l.toXPath())
  })

  it('should find element with attribute value starts with text', () => {
    const l = Locator.build('a').withAttrStartsWith('class', 'ps-menu-button')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(10, l.toXPath())
  })

  it('should find element with attribute value ends with text', () => {
    const l = Locator.build('a').withAttrEndsWith('class', 'ps-menu-button')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(9, l.toXPath())
  })

  it('should find element with attribute value contains text', () => {
    const l = Locator.build('a').withAttrContains('class', 'active')
    const nodes = xpath.select(l.toXPath(), doc)
    expect(nodes).to.have.length(1, l.toXPath())
  })

  describe('attribute value with quotes', () => {
    const quotesDoc = new DOMParser().parseFromString(`<html><body><input placeholder='Say "hi"'/><a href="https://example.com/it's">link</a></body></html>`, 'text/xml')

    it('should find element with attribute value starting with a double quote', () => {
      const l = Locator.build('input').withAttrStartsWith('placeholder', 'Say "')
      expect(xpath.select(l.toXPath(), quotesDoc)).to.have.length(1, l.toXPath())
    })

    it('should find element with attribute value ending with a double quote', () => {
      const l = Locator.build('input').withAttrEndsWith('placeholder', '"hi"')
      expect(xpath.select(l.toXPath(), quotesDoc)).to.have.length(1, l.toXPath())
    })

    it('should find element with attribute value containing a double quote', () => {
      const l = Locator.build('input').withAttrContains('placeholder', 'Say "hi"')
      expect(xpath.select(l.toXPath(), quotesDoc)).to.have.length(1, l.toXPath())
    })

    it('should find element with attribute value containing a single quote', () => {
      expect(xpath.select(Locator.build('a').withAttrStartsWith('href', "https://example.com/it'").toXPath(), quotesDoc)).to.have.length(1)
      expect(xpath.select(Locator.build('a').withAttrEndsWith('href', "it's").toXPath(), quotesDoc)).to.have.length(1)
      expect(xpath.select(Locator.build('a').withAttrContains('href', "it's").toXPath(), quotesDoc)).to.have.length(1)
    })

    it('should find element by CSS with a single quote in the attribute value', () => {
      const selectors = [`[href="https://example.com/it's"]`, `[href='https://example.com/it\\'s']`, `[href^="https://example.com/it'"]`, `[href$="it's"]`, `[href*="it's"]:last-child`, `[href$='it\\'s']:last-child`]
      for (const css of selectors) {
        const l = Locator.build(css).withText('link')
        expect(xpath.select(l.toXPath(), quotesDoc)).to.have.length(1, l.toXPath())
      }
    })
  })

  describe('Locator.clickable.self', () => {
    it('picks deepest descendant, not a container whose string-value merely concatenates the literal (tablist regression)', () => {
      const tabsXml = `<root>
        <ul role="tablist" id="tabs">
          <li role="tab" data-tab="description"><span class="tab-text">Description</span></li>
          <li role="tab" data-tab="code"><span class="tab-text">Code template</span></li>
          <li role="tab" data-tab="attachments"><span class="tab-text">Attachments</span></li>
          <li role="tab" data-tab="runs"><span class="tab-text">Runs</span></li>
          <li role="tab" data-tab="history"><span class="tab-text">History</span></li>
        </ul>
      </root>`
      const tabsDoc = new DOMParser().parseFromString(tabsXml, 'text/xml')
      const ul = xpath.select1('//ul', tabsDoc)
      const xp = Locator.clickable.self("'Description'")
      const nodes = xpath.select(xp, ul)

      expect(nodes).to.have.length(1, xp)
      expect(nodes[0].tagName).to.eql('span')
      expect(nodes[0].textContent.trim()).to.eql('Description')
    })

    it('matches self when context element has the literal in direct text and no descendants contain it', () => {
      const leafXml = '<root><div id="btn">Submit</div></root>'
      const leafDoc = new DOMParser().parseFromString(leafXml, 'text/xml')
      const div = xpath.select1('//div', leafDoc)
      const xp = Locator.clickable.self("'Submit'")
      const nodes = xpath.select(xp, div)

      expect(nodes).to.have.length(1, xp)
      expect(nodes[0].getAttribute('id')).to.eql('btn')
    })

    it('matches self when @value attribute contains the literal', () => {
      const inputXml = '<root><input type="submit" value="Submit" id="inp"/></root>'
      const inputDoc = new DOMParser().parseFromString(inputXml, 'text/xml')
      const input = xpath.select1('//input', inputDoc)
      const xp = Locator.clickable.self("'Submit'")
      const nodes = xpath.select(xp, input)

      expect(nodes).to.have.length(1, xp)
      expect(nodes[0].getAttribute('id')).to.eql('inp')
    })
  })

  describe('Locator.clickable.wide', () => {
    it('matches an ARIA widget role (tab) by text within a container', () => {
      const tabsXml = `<root>
        <ul role="tablist" id="tabs">
          <li role="tab" data-tab="description"><span class="tab-text">Description</span></li>
          <li role="tab" data-tab="code"><span class="tab-text">Code template</span></li>
          <li role="tab" data-tab="attachments"><span class="tab-text">Attachments</span></li>
          <li role="tab" data-tab="runs"><span class="tab-text">Runs</span></li>
          <li role="tab" data-tab="history"><span class="tab-text">History</span></li>
        </ul>
      </root>`
      const tabsDoc = new DOMParser().parseFromString(tabsXml, 'text/xml')
      const ul = xpath.select1('//ul', tabsDoc)
      const xp = Locator.clickable.wide("'Description'")
      const nodes = xpath.select(xp, ul)

      const tabMatches = nodes.filter(n => n.getAttribute && n.getAttribute('role') === 'tab')
      expect(tabMatches).to.have.length(1, xp)
      expect(tabMatches[0].getAttribute('data-tab')).to.eql('description')
    })

    it('matches an element labelled via aria-labelledby pointing at text', () => {
      const xml = `<root>
        <button id="open" aria-labelledby="lbl"></button>
        <span id="lbl">Open dialog</span>
        <button>Other</button>
      </root>`
      const xdoc = new DOMParser().parseFromString(xml, 'text/xml')
      const root = xpath.select1('//root', xdoc)
      const xp = Locator.clickable.wide("'Open dialog'")
      const nodes = xpath.select(xp, root)
      const buttons = nodes.filter(n => n.tagName === 'button' && n.getAttribute('id') === 'open')
      expect(buttons).to.have.length(1, xp)
    })

    it('does not match elements without aria-labelledby when no other branch hits', () => {
      const xml = `<root>
        <span id="lbl">Some text</span>
        <button>Unrelated</button>
      </root>`
      const xdoc = new DOMParser().parseFromString(xml, 'text/xml')
      const root = xpath.select1('//root', xdoc)
      const xp = Locator.clickable.wide("'Some text'")
      const nodes = xpath.select(xp, root)
      // No buttons or links match; only the <span> via .//label[contains...] won't fire either.
      expect(nodes.filter(n => n.tagName === 'button')).to.have.length(0, xp)
    })

    it('matches role="menuitem" by text', () => {
      const menuXml = `<root>
        <ul role="menu">
          <li role="menuitem" id="save">Save</li>
          <li role="menuitem" id="rename">Rename</li>
        </ul>
      </root>`
      const menuDoc = new DOMParser().parseFromString(menuXml, 'text/xml')
      const menu = xpath.select1('//ul', menuDoc)
      const nodes = xpath.select(Locator.clickable.wide("'Rename'"), menu)
      const items = nodes.filter(n => n.getAttribute && n.getAttribute('role') === 'menuitem')
      expect(items).to.have.length(1)
      expect(items[0].getAttribute('id')).to.eql('rename')
    })
  })

  describe('Locator.checkable.byText', () => {
    const select = (xml, literal) => {
      const doc = new DOMParser().parseFromString(xml, 'text/xml')
      return xpath.select(Locator.checkable.byText(literal), xpath.select1('//root', doc))
    }

    it('matches a native input labelled by label[for]', () => {
      const nodes = select('<root><input type="checkbox" id="a"/><label for="a">I Agree</label></root>', "'I Agree'")
      expect(nodes).to.have.length(1)
      expect(nodes[0].getAttribute('id')).to.eql('a')
    })

    it('matches a role=checkbox labelled by label[for]', () => {
      const nodes = select('<root><button role="checkbox" id="a"></button><label for="a">Accept terms</label></root>', "'Accept terms'")
      expect(nodes).to.have.length(1)
      expect(nodes[0].tagName).to.eql('button')
    })

    it('matches a role=switch labelled by aria-labelledby', () => {
      const nodes = select('<root><span role="switch" aria-labelledby="l"></span><label id="l">Airplane mode</label></root>', "'Airplane mode'")
      expect(nodes).to.have.length(1)
      expect(nodes[0].getAttribute('role')).to.eql('switch')
    })

    it('matches a role=radio named by aria-label', () => {
      const nodes = select('<root><span role="radio" aria-label="Compact"></span></root>', "'Compact'")
      expect(nodes).to.have.length(1)
      expect(nodes[0].getAttribute('role')).to.eql('radio')
    })

    it('resolves the visible control, not the aria-hidden input the label points at', () => {
      const xml =
        '<root>' +
        '<span role="checkbox" aria-labelledby="l" id="visible"></span>' +
        '<input type="checkbox" id="mirror" aria-hidden="true"/>' +
        '<label for="mirror" id="l">Accept terms</label>' +
        '</root>'
      const nodes = select(xml, "'Accept terms'")
      expect(nodes).to.have.length(1)
      expect(nodes[0].getAttribute('id')).to.eql('visible')
    })
  })
})

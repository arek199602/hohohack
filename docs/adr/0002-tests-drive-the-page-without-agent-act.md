# Tests drive the page with plain locators, never agent.act

e2e's headline feature is `agent.act`, where a model drives the browser. Our tests use plain locators and a test id on each row instead, and run one at a time against a production build. A recorded `agent.act` step can replay on the wrong one of several same-named buttons and still pass (e2e issue #2052), and a claimed pass that fails in front of the jury costs 10 points. Plain locators also mean the tests need no model of their own: the only model in a green run is the product's agent.

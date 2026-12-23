'use strict';

/**
 * Links to the Taskade developer platform.
 * This package runs no code on install.
 */
const links = Object.freeze({
  website: 'https://www.taskade.com',
  docs: 'https://www.taskade.com/docs',
  apiReferenceV2: 'https://www.taskade.com/api/documentation/v2',
  openApiV2: 'https://www.taskade.com/api/documentation/v2/json',
  openApiV1: 'https://www.taskade.com/api/documentation/v1/json',
  mcpServer: 'https://www.taskade.com/mcp',
  mcpDocs: 'https://www.taskade.com/docs/mcp',
  mcpPackage: '@taskade/mcp-server',
  cliPackage: '@taskade/cli',
  github: 'https://github.com/taskade',
});

/** Base URL of the Taskade REST API. */
const apiBaseUrl = 'https://www.taskade.com/api';

module.exports = { links, apiBaseUrl };

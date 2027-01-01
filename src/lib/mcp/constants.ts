export const MCP_SCOPE_READ = 'posture:read' as const;
export const MCP_SCOPE_PHOTOS = 'posture:photos' as const;
export const MCP_DEFAULT_SCOPES = [MCP_SCOPE_READ] as const;
export const MCP_SCOPES = [
  'openid',
  'offline_access',
  MCP_SCOPE_READ,
  MCP_SCOPE_PHOTOS,
] as const;

module.exports = {
  apps: [{
    name: 'wellclinic-api',
    script: 'src/index.js',
    instances: 1,
    exec_mode: 'fork',
    autorestart: true,
    max_memory_restart: '500M',
    env: { NODE_ENV: 'production' },
    error_file: '/var/log/wellclinic/api-error.log',
    out_file: '/var/log/wellclinic/api-out.log',
    time: true,
  }],
};

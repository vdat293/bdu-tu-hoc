// Preset catalog for INF1003 Bài 3 & Bài 4 source packages (src1..src13).
// Ports and Google Drive folder links are verified against the actual 13 src repositories.
export const INF1003_SOURCE_PRESETS = [
  {
    id: 'default',
    label: 'Mặc định',
    fePort: '80',
    bePort: '8000',
    theme: 'ecs-alb-asg (gốc)',
    driveUrl: '',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src1',
    label: 'src1',
    fePort: '4130',
    bePort: '7130',
    theme: 'Bản 1 (Emerald)',
    driveUrl: 'https://drive.google.com/drive/folders/19vL05NSjrifHeKFQBOwOPYhnPPrXefQ8',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src2',
    label: 'src2',
    fePort: '4240',
    bePort: '7240',
    theme: 'Bản 2 (Violet)',
    driveUrl: 'https://drive.google.com/drive/folders/1CvDhySox-hjdlMiPGwBNwnRpNLmc_tqs',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src3',
    label: 'src3',
    fePort: '4350',
    bePort: '7350',
    theme: 'Bản 3 (Crimson)',
    driveUrl: 'https://drive.google.com/drive/folders/1n2nDMMUhudYjBEH9UQjGY07kiyg426Z_',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src4',
    label: 'src4',
    fePort: '4470',
    bePort: '7470',
    theme: 'Bản 4 (Teal)',
    driveUrl: 'https://drive.google.com/drive/folders/19yVyBFl5pOqtEE8EBzXkE5BoHYEMOZve',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src5',
    label: 'src5',
    fePort: '4580',
    bePort: '7580',
    theme: 'Bản 5 (Graphite)',
    driveUrl: 'https://drive.google.com/drive/folders/1DXOQ7-jYYb7EdU_FcCfhqtn0eyyDtSKn',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src6',
    label: 'src6',
    fePort: '4620',
    bePort: '7620',
    theme: 'Bản 6 (Indigo)',
    driveUrl: 'https://drive.google.com/drive/folders/1gaw3PaXuq-M7xaUzBhJrhfsPmKeyZr_B',
    hasKeepAlive: true,
    hasStressEndpoint: true,
    defaultDbName: 'todo_db',
    defaultS3Prefix: 'anh/'
  },
  {
    id: 'src7',
    label: 'src7',
    fePort: '4710',
    bePort: '7710',
    theme: 'Bản 7',
    driveUrl: 'https://drive.google.com/drive/folders/11i2979XuPG3qQ8Qrs8IbTkzs19VRBnVG',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_7',
    defaultS3Prefix: 'anh-src7/'
  },
  {
    id: 'src8',
    label: 'src8',
    fePort: '4830',
    bePort: '7830',
    theme: 'Bản 8',
    driveUrl: 'https://drive.google.com/drive/folders/1wGm1z3uUtF5KfB6etvbu91qFVHdY6G_4',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_8',
    defaultS3Prefix: 'anh-src8/'
  },
  {
    id: 'src9',
    label: 'src9',
    fePort: '4940',
    bePort: '7940',
    theme: 'Bản 9',
    driveUrl: 'https://drive.google.com/drive/folders/1Q7V0fZkWEv8JCzKTJuNA7nf16omn20i7',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_9',
    defaultS3Prefix: 'anh-src9/'
  },
  {
    id: 'src10',
    label: 'src10',
    fePort: '4160',
    bePort: '7160',
    theme: 'Bản 10',
    driveUrl: 'https://drive.google.com/drive/folders/1ERBMXRSTaMdinJ7XE_1flkOjmXcyu_lj',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_10',
    defaultS3Prefix: 'anh-src10/'
  },
  {
    id: 'src11',
    label: 'src11',
    fePort: '4270',
    bePort: '7270',
    theme: 'Bản 11',
    driveUrl: 'https://drive.google.com/drive/folders/1u4DAyav5iWhZiVEyx9PtGwxn31yFqnk5',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_11',
    defaultS3Prefix: 'anh-src11/'
  },
  {
    id: 'src12',
    label: 'src12',
    fePort: '4390',
    bePort: '7390',
    theme: 'Bản 12',
    driveUrl: 'https://drive.google.com/drive/folders/1KpAG9CGDBdYEZ2JruJoqWIrGu9Wu7ey7',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_12',
    defaultS3Prefix: 'anh-src12/'
  },
  {
    id: 'src13',
    label: 'src13',
    fePort: '4510',
    bePort: '7510',
    theme: 'Bản 13',
    driveUrl: 'https://drive.google.com/drive/folders/1YJ-YXpi8Y5-tVrD9905DUFz3ZbZ6dnhq',
    hasKeepAlive: false,
    hasStressEndpoint: false,
    defaultDbName: 'todo_db_13',
    defaultS3Prefix: 'anh-src13/'
  }
];

export function findSourcePreset(id) {
  if (!id) return null;
  return INF1003_SOURCE_PRESETS.find((item) => item.id === id) || null;
}

/**
 * Apparence des joueurs attablés à la Taverne, déduite de leur identifiant : la même couleur
 * habille le personnage en 3D et marque son avatar dans la liste des présents. Ce fichier
 * n'importe pas three.js, pour rester léger côté écran.
 */
const TUNICS = ['#a35ce0', '#2fbfa8', '#ff7aa8', '#ffb03b', '#7ccb5a', '#ec5b4d', '#5ad1ff']
const SKINS = ['#ffd2ae', '#f0b48a', '#c98a62', '#8d5a3c']
const HAIRS = ['#3b2418', '#d9a441', '#8a3b1e', '#222222', '#e8e2d6']
/** Couleur du joueur qui regarde. */
const ME = '#3d7cf0'

function hashOf(id: string) {
  let hash = 0
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0
  return Math.abs(hash)
}

export function patronLook(id: string, me: boolean) {
  const hash = hashOf(id)
  return {
    tunic: me ? ME : TUNICS[hash % TUNICS.length],
    skin: SKINS[(hash >> 3) % SKINS.length],
    hair: HAIRS[(hash >> 5) % HAIRS.length],
    hat: (hash >> 7) % 3 === 0 ? TUNICS[(hash >> 9) % TUNICS.length] : undefined,
    phase: (hash % 100) / 15,
  }
}

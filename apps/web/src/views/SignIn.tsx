import { SignIn as LocalSignIn } from '@robbie-brain/ui';

/** The web app is served by the server it signs in to, so there is no address to ask for. */
export function SignIn() {
  return <LocalSignIn />;
}

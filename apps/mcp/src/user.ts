import { type AuthUser, type Db, findUserByEmail, listUsers } from '@certihelp/core';

/** Startup failure with a message meant for the person who configured the server (Korean). */
export class UserResolutionError extends Error {}

/**
 * Chooses the account the stdio server works for:
 * 1. CERTIHELP_USER_EMAIL, if set (must match an existing account);
 * 2. otherwise the only account in the database.
 * With no accounts, or several and no CERTIHELP_USER_EMAIL, it fails with a message that says what to do.
 */
export async function resolveUser(db: Db, env: NodeJS.ProcessEnv = process.env): Promise<AuthUser> {
  const email = env.CERTIHELP_USER_EMAIL?.trim();
  if (email) {
    const user = await findUserByEmail(db, email);
    if (!user) {
      throw new UserResolutionError(
        `CERTIHELP_USER_EMAIL(${email})에 해당하는 계정이 없습니다. 웹 앱에서 이 이메일로 회원가입했는지 확인하세요.`,
      );
    }
    return user;
  }

  const users = await listUsers(db);
  if (users.length === 1) return users[0];
  if (users.length === 0) {
    throw new UserResolutionError(
      '등록된 계정이 없습니다. 먼저 웹 앱(http://localhost:3000)에서 회원가입한 뒤 다시 실행하세요.',
    );
  }
  throw new UserResolutionError(
    '계정이 여러 개라서 사용자를 정할 수 없습니다. 환경 변수 CERTIHELP_USER_EMAIL에 사용할 계정의 이메일을 지정하세요.',
  );
}

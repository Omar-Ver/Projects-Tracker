package com.poms.security;

import com.poms.config.AppProperties;
import com.poms.service.UserService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

/**
 * On an empty database, creates the first administrator from ADMIN_USERNAME / ADMIN_PASSWORD.
 * Without ADMIN_PASSWORD a random password is generated and printed in the log once.
 * Either way the administrator must choose a new password at first sign-in.
 */
@Component
@Order(0)
public class UserBootstrap implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(UserBootstrap.class);

    private final UserService users;
    private final AppProperties props;

    public UserBootstrap(UserService users, AppProperties props) {
        this.users = users; this.props = props;
    }

    @Override
    public void run(String... args) {
        boolean fresh = users.count() == 0;
        if (props.demoLogins()) {
            users.ensureDemoUsers();
            log.warn("DEMO_LOGINS=true: one-click demo sign-in is enabled. Turn it off for real use.");
        }
        if (!fresh) {
            if (props.adminReset()) recover();
            return;
        }
        boolean generated = props.adminPassword() == null || props.adminPassword().isBlank();
        String password = users.bootstrapAdmin(props.adminUsername(), props.adminPassword());
        if (generated) {
            log.warn("""

                    =====================================================================
                      First start: administrator account created
                        username: {}
                        password: {}
                      You will be asked to choose a new password after signing in.
                      (Set ADMIN_PASSWORD to choose this password yourself.)
                    =====================================================================""",
                    props.adminUsername(), password);
        } else {
            log.info("First start: administrator '{}' created with the password from ADMIN_PASSWORD.", props.adminUsername());
        }
    }

    /** ADMIN_RESET=true: regain access when every administrator is locked out. */
    private void recover() {
        if (props.adminPassword() == null || props.adminPassword().isBlank()) {
            log.error("ADMIN_RESET=true but ADMIN_PASSWORD is empty - nothing was changed.");
            return;
        }
        users.recoverAdmin(props.adminUsername(), props.adminPassword());
        log.warn("ADMIN_RESET: '{}' is now an enabled administrator with the password from ADMIN_PASSWORD "
                + "(must be changed at sign-in). Remove ADMIN_RESET and ADMIN_PASSWORD and restart.", props.adminUsername());
    }
}

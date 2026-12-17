package com.poms.service;

import org.apache.poi.poifs.filesystem.DirectoryEntry;
import org.apache.poi.poifs.filesystem.POIFSFileSystem;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

import static org.assertj.core.api.Assertions.assertThat;

class EmailReaderTest {

    @Test
    void emlWithHtmlInlinePictureAndAttachment() {
        String pic = Base64.getEncoder().encodeToString(new byte[]{(byte) 0x89, 'P', 'N', 'G'});
        String pdf = Base64.getEncoder().encodeToString("%PDF-1.4 test".getBytes(StandardCharsets.US_ASCII));
        String eml = String.join("\r\n",
                "From: =?UTF-8?B?2YXZhtmJ?= <mona@example.test>",
                "To: =?utf-8?q?Omar?= <omar@example.test>",
                "Cc: Héba – HR <heba@example.test>",
                "Subject: =?UTF-8?Q?Offer_=E2=80=93_Java?=",
                "Date: Mon, 1 Jun 2026 10:00:00 +0200",
                "MIME-Version: 1.0",
                "Content-Type: multipart/mixed; boundary=\"outer\"",
                "",
                "--outer",
                "Content-Type: multipart/related; boundary=\"rel\"",
                "",
                "--rel",
                "Content-Type: multipart/alternative; boundary=alt",
                "",
                "--alt",
                "Content-Type: text/plain; charset=utf-8",
                "Content-Transfer-Encoding: quoted-printable",
                "",
                "Hello =E2=80=93 plain",
                "--alt",
                "Content-Type: text/html; charset=utf-8",
                "",
                "<p>Hello <b>there</b></p><img src=\"cid:logo@x\">",
                "--alt--",
                "--rel",
                "Content-Type: image/png",
                "Content-ID: <logo@x>",
                "Content-Transfer-Encoding: base64",
                "",
                pic,
                "--rel--",
                "--outer",
                "Content-Type: application/pdf; name=\"contract.pdf\"",
                "Content-Disposition: attachment; filename*=UTF-8''Signed%20contract.pdf",
                "Content-Transfer-Encoding: base64",
                "",
                pdf,
                "--outer--", "");
        EmailReader.Mail m = EmailReader.read(eml.getBytes(StandardCharsets.UTF_8), false);
        assertThat(m.subject()).isEqualTo("Offer – Java");
        assertThat(m.from()).isEqualTo("منى <mona@example.test>");
        assertThat(m.date()).startsWith("Mon, 1 Jun 2026");
        assertThat(m.cc()).isEqualTo("Héba – HR <heba@example.test>");
        assertThat(m.to()).isEqualTo("Omar <omar@example.test>");
        assertThat(m.text()).contains("Hello – plain");
        assertThat(m.html()).contains("<b>there</b>").contains("src=\"data:image/png;base64,").doesNotContain("cid:");
        assertThat(m.attachments()).hasSize(1);
        assertThat(m.attachments().get(0).name()).isEqualTo("Signed contract.pdf");
        assertThat(new String(m.attachments().get(0).data(), StandardCharsets.US_ASCII)).isEqualTo("%PDF-1.4 test");
    }

    @Test
    void outlookMsg() throws Exception {
        byte[] msg;
        try (POIFSFileSystem fs = new POIFSFileSystem(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            DirectoryEntry root = fs.getRoot();
            root.createDocument("__substg1.0_0037001F", new ByteArrayInputStream("Interview invite".getBytes(StandardCharsets.UTF_16LE)));
            root.createDocument("__substg1.0_0C1A001F", new ByteArrayInputStream("Mona HR".getBytes(StandardCharsets.UTF_16LE)));
            root.createDocument("__substg1.0_5D01001F", new ByteArrayInputStream("mona@example.test".getBytes(StandardCharsets.UTF_16LE)));
            root.createDocument("__substg1.0_0E04001F", new ByteArrayInputStream("Omar".getBytes(StandardCharsets.UTF_16LE)));
            root.createDocument("__substg1.0_1000001F", new ByteArrayInputStream("See you at 10".getBytes(StandardCharsets.UTF_16LE)));
            root.createDocument("__substg1.0_007D001F", new ByteArrayInputStream("Received: x\r\nDate: Tue, 2 Jun 2026 09:00:00 +0200\r\n".getBytes(StandardCharsets.UTF_16LE)));
            DirectoryEntry att = root.createDirectory("__attach_version1.0_#00000000");
            att.createDocument("__substg1.0_3707001F", new ByteArrayInputStream("cv.docx".getBytes(StandardCharsets.UTF_16LE)));
            att.createDocument("__substg1.0_37010102", new ByteArrayInputStream(new byte[]{'P', 'K', 3, 4}));
            fs.writeFilesystem(out);
            msg = out.toByteArray();
        }
        EmailReader.Mail m = EmailReader.read(msg, true);
        assertThat(m.subject()).isEqualTo("Interview invite");
        assertThat(m.from()).isEqualTo("Mona HR <mona@example.test>");
        assertThat(m.to()).isEqualTo("Omar");
        assertThat(m.date()).isEqualTo("Tue, 2 Jun 2026 09:00:00 +0200");
        assertThat(m.text()).isEqualTo("See you at 10");
        assertThat(m.attachments()).extracting(EmailReader.Part::name).containsExactly("cv.docx");
    }
}

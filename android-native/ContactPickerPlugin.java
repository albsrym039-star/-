package com.smartdebtledger.app;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Zero-permission native Android contact picker using Intent.ACTION_PICK.
 * Grants temporary read access solely to the single contact selected by the user.
 */
@CapacitorPlugin(name = "NativeContactPicker")
public class ContactPickerPlugin extends Plugin {

    @PluginMethod
    public void pickContact(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_PICK);
        intent.setDataAndType(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE
        );
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        try {
            startActivityForResult(call, intent, "handlePickContactResult");
        } catch (Exception primaryError) {
            try {
                Intent fallback = new Intent(Intent.ACTION_PICK, ContactsContract.Contacts.CONTENT_URI);
                fallback.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivityForResult(call, fallback, "handlePickContactResult");
            } catch (Exception fallbackError) {
                call.reject("No contacts app available on this device.", fallbackError);
            }
        }
    }

    @ActivityCallback
    private void handlePickContactResult(PluginCall call, ActivityResult result) {
        if (call == null) return;

        if (result == null || result.getResultCode() != Activity.RESULT_OK) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        Intent data = result.getData();
        Uri contactUri = data != null ? data.getData() : null;
        if (contactUri == null) {
            JSObject cancelled = new JSObject();
            cancelled.put("cancelled", true);
            call.resolve(cancelled);
            return;
        }

        String name = "";
        String phone = "";

        String[] projection = new String[]{
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        };

        try (Cursor cursor = getContext().getContentResolver().query(contactUri, projection, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int nameIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numberIndex = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                if (nameIndex >= 0 && !cursor.isNull(nameIndex)) {
                    name = cursor.getString(nameIndex);
                }
                if (numberIndex >= 0 && !cursor.isNull(numberIndex)) {
                    phone = cursor.getString(numberIndex);
                }
            }
        } catch (Exception ignored) {
            // Fall through to ContactsContract.Contacts lookup for ROMs returning a contact URI
        }

        if (phone.isEmpty()) {
            try (Cursor contactCursor = getContext().getContentResolver().query(
                    contactUri,
                    new String[]{ContactsContract.Contacts._ID, ContactsContract.Contacts.DISPLAY_NAME},
                    null,
                    null,
                    null
            )) {
                if (contactCursor != null && contactCursor.moveToFirst()) {
                    int idIndex = contactCursor.getColumnIndex(ContactsContract.Contacts._ID);
                    int dispIndex = contactCursor.getColumnIndex(ContactsContract.Contacts.DISPLAY_NAME);
                    if (name.isEmpty() && dispIndex >= 0 && !contactCursor.isNull(dispIndex)) {
                        name = contactCursor.getString(dispIndex);
                    }
                    if (idIndex >= 0 && !contactCursor.isNull(idIndex)) {
                        String contactId = contactCursor.getString(idIndex);
                        try (Cursor phoneCursor = getContext().getContentResolver().query(
                                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                                new String[]{ContactsContract.CommonDataKinds.Phone.NUMBER},
                                ContactsContract.CommonDataKinds.Phone.CONTACT_ID + " = ?",
                                new String[]{contactId},
                                null
                        )) {
                            if (phoneCursor != null && phoneCursor.moveToFirst()) {
                                int numIdx = phoneCursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                                if (numIdx >= 0 && !phoneCursor.isNull(numIdx)) {
                                    phone = phoneCursor.getString(numIdx);
                                }
                            }
                        }
                    }
                }
            } catch (Exception err) {
                call.reject("Failed to read selected contact.", err);
                return;
            }
        }

        JSObject response = new JSObject();
        response.put("cancelled", false);
        response.put("name", name != null ? name.trim() : "");
        response.put("phone", phone != null ? phone.trim() : "");
        call.resolve(response);
    }
}
